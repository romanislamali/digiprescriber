import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Caller } from '../authorization/caller.js';
import {
  AuditedRefusal,
  type TenantContext,
  TenantDatabase,
  type TenantTransaction,
} from '../database/tenant-database.js';
import type { PatientSex } from '../generated/prisma/enums.js';
import {
  ageOn,
  birthDateFromAge,
  type CalendarDate,
  MAX_AGE_YEARS,
  todayIn,
} from './birth-date.js';
import {
  type CreatePatient,
  normalizePhone,
  normalizeText,
  type PatientDetails,
  type SearchPatients,
  type UpdatePatient,
} from './patient-input.js';

const PAGE_SIZE = 20;
const DUPLICATES_SHOWN = 5;

export interface Patient {
  id: string;
  fullName: string;
  sex: PatientSex;
  dateOfBirth: CalendarDate | null;
  /** Worked out from an age, so only the age is meaningful. */
  dateOfBirthIsEstimated: boolean;
  phone: string | null;
  version: number;
}

export const PATIENT_FIELDS = {
  id: true,
  fullName: true,
  sex: true,
  dateOfBirth: true,
  dateOfBirthIsEstimated: true,
  phone: true,
  version: true,
} as const;

type Row = Omit<Patient, 'dateOfBirth'> & { dateOfBirth: Date | null };
export const toPatient = (row: Row): Patient => ({
  ...row,
  dateOfBirth: row.dateOfBirth?.toISOString().slice(0, 10) ?? null,
});

/** `%` and `_` are wildcards in the database's text search; people mean them literally. */
const literal = (text: string) => text.replace(/[\\%_]/g, '\\$&');

const RESOURCE = 'patient';

@Injectable()
export class PatientsService {
  constructor(private readonly database: TenantDatabase) {}

  /** Newest first, by part of the name or phone number. */
  search(
    caller: Caller,
    { query, after }: SearchPatients,
  ): Promise<{ patients: Patient[]; hasMore: boolean }> {
    return this.database.run(caller, 'patient.read', async (tx, { tenantId, audit }) => {
      const name = normalizeText(query);
      const phone = normalizePhone(query);
      const rows = await tx.patient.findMany({
        where: {
          tenantId,
          archivedAt: null,
          ...(after && { id: { lt: after } }), // IDs increase with time
          ...(name && {
            OR: [
              { fullName: { contains: literal(name), mode: 'insensitive' } },
              ...(/^\+?\d{3,}$/.test(phone) ? [{ phone: { contains: phone } }] : []),
            ],
          }),
        },
        orderBy: { id: 'desc' },
        take: PAGE_SIZE + 1,
        select: PATIENT_FIELDS,
      });
      const patients = rows.slice(0, PAGE_SIZE).map(toPatient);
      audit({ action: 'patient.search', resourceType: RESOURCE, resultCount: patients.length });
      return { patients, hasMore: rows.length > PAGE_SIZE };
    });
  }

  read(caller: Caller, id: string): Promise<Patient> {
    return this.database.run(caller, 'patient.read', async (tx, context) => {
      const patient = await this.find(tx, context, id, 'patient.read');
      context.audit({ action: 'patient.read', resourceType: RESOURCE, resourceId: id });
      return patient;
    });
  }

  create(caller: Caller, input: CreatePatient): Promise<Patient> {
    return this.database.run(caller, 'patient.write', async (tx, context) => {
      const { tenantId, membershipId, audit } = context;
      if (!input.confirmedNotDuplicate) await this.warnAboutDuplicates(tx, context, input);
      const row = await tx.patient.create({
        data: {
          tenantId,
          createdByMembershipId: membershipId,
          fullName: input.fullName,
          sex: input.sex,
          phone: input.phone,
          ...(await this.birthColumns(tx, context, input.birth, null)),
        },
        select: PATIENT_FIELDS,
      });
      audit({ action: 'patient.create', resourceType: RESOURCE, resourceId: row.id });
      return toPatient(row);
    });
  }

  update(caller: Caller, id: string, { version, ...input }: UpdatePatient): Promise<Patient> {
    return this.database.run(caller, 'patient.write', async (tx, context) => {
      const action = 'patient.update';
      const before = await this.find(tx, context, id, action);
      const birth = await this.birthColumns(tx, context, input.birth, before);
      // Checking the version in the update itself also catches a simultaneous save.
      const { count } = await tx.patient.updateMany({
        where: { id, tenantId: context.tenantId, archivedAt: null, version },
        data: {
          fullName: input.fullName,
          sex: input.sex,
          phone: input.phone,
          ...birth,
          version: { increment: 1 },
        },
      });
      if (count !== 1) {
        throw new AuditedRefusal(
          new ConflictException({
            statusCode: 409,
            code: 'STALE_VERSION',
            message: 'This record was changed in the meantime. Load it again.',
          }),
          { action, resourceType: RESOURCE, resourceId: id },
        );
      }
      const after = await this.find(tx, context, id, action);
      const changedFields = (
        ['fullName', 'sex', 'dateOfBirth', 'dateOfBirthIsEstimated', 'phone'] as const
      ).filter((field) => before[field] !== after[field]);
      context.audit({ action, resourceType: RESOURCE, resourceId: id, changedFields });
      return after;
    });
  }

  /** Another workspace's patient is indistinguishable from one that does not exist. */
  private async find(
    tx: TenantTransaction,
    { tenantId }: TenantContext,
    id: string,
    action: `patient.${string}`,
  ): Promise<Patient> {
    const row = await tx.patient.findFirst({
      where: { id, tenantId, archivedAt: null },
      select: PATIENT_FIELDS,
    });
    if (row) return toPatient(row);
    throw new AuditedRefusal(new NotFoundException(), {
      action,
      resourceType: RESOURCE,
      resourceId: id,
    });
  }

  /** A warning only: families share phone numbers, and different people share names. */
  private async warnAboutDuplicates(
    tx: TenantTransaction,
    { tenantId }: TenantContext,
    { fullName, phone }: CreatePatient,
  ): Promise<void> {
    const rows = await tx.patient.findMany({
      where: {
        tenantId,
        archivedAt: null,
        OR: [
          { fullName: { equals: literal(fullName), mode: 'insensitive' } },
          ...(phone ? [{ phone }] : []),
        ],
      },
      orderBy: { id: 'desc' },
      take: DUPLICATES_SHOWN,
      select: PATIENT_FIELDS,
    });
    if (rows.length === 0) return;
    throw new AuditedRefusal(
      new ConflictException({
        statusCode: 409,
        code: 'POSSIBLE_DUPLICATE',
        message: 'Similar patients already exist.',
        patients: rows.map(toPatient),
      }),
      { action: 'patient.create', resourceType: RESOURCE, resultCount: rows.length },
    );
  }

  private async birthColumns(
    tx: TenantTransaction,
    { tenantId }: TenantContext,
    birth: PatientDetails['birth'],
    before: Patient | null,
  ): Promise<{ dateOfBirth: Date | null; dateOfBirthIsEstimated: boolean }> {
    if (!birth) return { dateOfBirth: null, dateOfBirthIsEstimated: false };
    const { timezone } = await tx.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: { timezone: true },
    });
    const today = todayIn(timezone);

    if (birth.kind === 'date') {
      const oldest = birthDateFromAge({ years: MAX_AGE_YEARS }, today);
      if (birth.date > today || birth.date < oldest) {
        throw new BadRequestException({
          statusCode: 400,
          code: 'INVALID_INPUT',
          message: 'Some fields are missing or not valid.',
          fields: ['birth.date'],
        });
      }
      return { dateOfBirth: new Date(birth.date), dateOfBirthIsEstimated: false };
    }

    // Saving a form with an unchanged age must not make the patient younger each time.
    if (before?.dateOfBirth && before.dateOfBirthIsEstimated) {
      const { years, months } = ageOn(before.dateOfBirth, today);
      if (years === birth.years && (birth.months === undefined || birth.months === months)) {
        return { dateOfBirth: new Date(before.dateOfBirth), dateOfBirthIsEstimated: true };
      }
    }
    return { dateOfBirth: new Date(birthDateFromAge(birth, today)), dateOfBirthIsEstimated: true };
  }
}
