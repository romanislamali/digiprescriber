import { isDeepStrictEqual } from 'node:util';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Caller } from '../authorization/caller.js';
import {
  AuditedRefusal,
  type TenantContext,
  TenantDatabase,
  type TenantTransaction,
} from '../database/tenant-database.js';
import { type Patient, PATIENT_FIELDS, toPatient } from '../patients/patients.service.js';
import {
  type DiscardDraft,
  type DraftContent,
  draftContent,
  type SaveDraft,
  type StartDraft,
} from './draft-input.js';

/** Far more than one doctor writes for one patient. */
const DRAFTS_SHOWN = 100;

export interface Draft {
  id: string;
  version: number;
  startedAt: Date;
  patient: Patient;
  content: DraftContent;
}
export interface DraftListEntry {
  id: string;
  startedAt: Date;
  updatedAt: Date;
  diagnosis: string;
}

const CONTENT_FIELDS = {
  chiefComplaints: true,
  history: true,
  examination: true,
  diagnosis: true,
  investigations: true,
  medicines: true,
  advice: true,
  followUp: true,
} as const;
const SECTIONS = Object.keys(CONTENT_FIELDS) as (keyof DraftContent)[];

const RESOURCE = 'prescription';

/**
 * Prescription drafts. Only the responsible doctor can reach one; to anybody else it does not
 * exist. See docs/architecture/prescription-drafts.md.
 */
@Injectable()
export class PrescriptionsService {
  constructor(private readonly database: TenantDatabase) {}

  /** Starts a visit with an empty draft. */
  start(caller: Caller, { patientId }: StartDraft): Promise<string> {
    return this.database.run(caller, 'prescription.draft', async (tx, context) => {
      const { tenantId, membershipId, audit } = context;
      await this.requirePatient(tx, context, patientId, 'consultation.start');
      const consultation = await tx.consultation.create({
        data: { tenantId, patientId, doctorMembershipId: membershipId },
        select: { id: true },
      });
      const { id } = await tx.prescription.create({
        data: { tenantId, consultationId: consultation.id },
        select: { id: true },
      });
      audit({
        action: 'consultation.start',
        resourceType: 'consultation',
        resourceId: consultation.id,
      });
      audit({ action: 'prescription.create', resourceType: RESOURCE, resourceId: id });
      return id;
    });
  }

  /** The caller's own drafts for one patient, newest first. */
  listForPatient(caller: Caller, patientId: string): Promise<DraftListEntry[]> {
    return this.database.run(caller, 'clinical.read', async (tx, context) => {
      await this.requirePatient(tx, context, patientId, 'prescription.list');
      const rows = await tx.prescription.findMany({
        where: {
          ...ownDrafts(context),
          consultation: { patientId, doctorMembershipId: context.membershipId },
        },
        orderBy: { id: 'desc' }, // IDs increase with time
        take: DRAFTS_SHOWN,
        select: {
          id: true,
          updatedAt: true,
          diagnosis: true,
          consultation: { select: { startedAt: true } },
        },
      });
      context.audit({
        action: 'prescription.list',
        resourceType: 'patient',
        resourceId: patientId,
        resultCount: rows.length,
      });
      return rows.map(({ consultation, ...row }) => ({ ...row, ...consultation }));
    });
  }

  read(caller: Caller, id: string): Promise<Draft> {
    return this.database.run(caller, 'clinical.read', async (tx, context) => {
      const draft = await this.find(tx, context, id, 'prescription.read');
      context.audit({ action: 'prescription.read', resourceType: RESOURCE, resourceId: id });
      return draft;
    });
  }

  /** Replaces the whole content and returns the new version. */
  save(caller: Caller, id: string, { version, ...content }: SaveDraft): Promise<number> {
    return this.database.run(caller, 'prescription.draft', async (tx, context) => {
      const action = 'prescription.update';
      const before = await this.find(tx, context, id, action);
      const changedFields = SECTIONS.filter(
        (section) => !isDeepStrictEqual(before.content[section], content[section]),
      );
      const event = { action, resourceType: RESOURCE, resourceId: id, changedFields } as const;
      // The browser repeats a save when the answer to the first one was lost.
      if (before.version === version + 1 && changedFields.length === 0) {
        context.audit(event);
        return before.version;
      }
      await this.change(tx, context, id, version, action, content);
      context.audit(event);
      return version + 1;
    });
  }

  /** Hides the draft. The record is kept. */
  discard(caller: Caller, id: string, { version }: DiscardDraft): Promise<void> {
    return this.database.run(caller, 'prescription.draft', async (tx, context) => {
      const action = 'prescription.discard';
      await this.find(tx, context, id, action);
      await this.change(tx, context, id, version, action, { discardedAt: new Date() });
      context.audit({ action, resourceType: RESOURCE, resourceId: id });
    });
  }

  /** Checking the version in the update itself also catches a simultaneous save. */
  private async change(
    tx: TenantTransaction,
    context: TenantContext,
    id: string,
    version: number,
    action: `prescription.${string}`,
    data: DraftContent | { discardedAt: Date },
  ): Promise<void> {
    const { count } = await tx.prescription.updateMany({
      where: { id, version, ...ownDrafts(context) },
      data: { ...data, version: { increment: 1 } },
    });
    if (count === 1) return;
    throw new AuditedRefusal(
      new ConflictException({
        statusCode: 409,
        code: 'STALE_VERSION',
        message: 'This record was changed in the meantime. Load it again.',
      }),
      { action, resourceType: RESOURCE, resourceId: id },
    );
  }

  private async find(
    tx: TenantTransaction,
    context: TenantContext,
    id: string,
    action: `prescription.${string}`,
  ): Promise<Draft> {
    const row = await tx.prescription.findFirst({
      where: { id, ...ownDrafts(context) },
      select: {
        ...CONTENT_FIELDS,
        version: true,
        consultation: { select: { startedAt: true, patient: { select: PATIENT_FIELDS } } },
      },
    });
    if (!row) {
      throw new AuditedRefusal(new NotFoundException(), {
        action,
        resourceType: RESOURCE,
        resourceId: id,
      });
    }
    const { version, consultation, ...content } = row;
    return {
      id,
      version,
      startedAt: consultation.startedAt,
      patient: toPatient(consultation.patient),
      content: draftContent.parse(content), // the database does not know what a medicine contains
    };
  }

  private async requirePatient(
    tx: TenantTransaction,
    { tenantId }: TenantContext,
    id: string,
    action: `${string}.${string}`,
  ): Promise<void> {
    const patient = await tx.patient.findFirst({
      where: { id, tenantId, archivedAt: null },
      select: { id: true },
    });
    if (patient) return;
    throw new AuditedRefusal(new NotFoundException(), {
      action,
      resourceType: 'patient',
      resourceId: id,
    });
  }
}

const ownDrafts = ({ tenantId, membershipId }: TenantContext) => ({
  tenantId,
  discardedAt: null,
  consultation: { doctorMembershipId: membershipId },
});
