import { z } from 'zod';
import { MAX_AGE_YEARS } from './birth-date.js';

/** Bangla digits are typed as naturally as Latin ones. */
const latinDigits = (text: string) =>
  text.replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - 0x09e6));

/** One spelling per name: Bangla letters such as "ড়" can be encoded in two ways. */
export const normalizeText = (text: string) => text.normalize('NFC').replace(/\s+/g, ' ').trim();

/** Bangladeshi mobile numbers are stored in the local form, 01XXXXXXXXX. */
export const normalizePhone = (text: string) =>
  latinDigits(text)
    .replace(/[\s().-]/g, '')
    .replace(/^(?:\+|00)?88(?=01\d{9}$)/, '');

const birth = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('date'), date: z.iso.date() }),
  z.strictObject({
    kind: z.literal('age'),
    years: z.int().min(0).max(MAX_AGE_YEARS),
    months: z.int().min(0).max(11).optional(),
  }),
]);

const details = {
  fullName: z
    .string()
    .max(400)
    .transform(normalizeText)
    .pipe(
      z
        .string()
        .min(1)
        .max(200)
        .regex(/^\P{Cc}*$/u),
    ),
  sex: z.enum(['FEMALE', 'MALE', 'OTHER', 'UNKNOWN']),
  birth: birth.nullable(),
  phone: z
    .string()
    .max(40)
    .transform(normalizePhone)
    .pipe(z.string().regex(/^\+?\d{5,15}$/))
    .nullable(),
};

/** Only the name is required to have a value. The others must be sent, but may be empty. */
export const createPatientBody = z.strictObject({
  ...details,
  /** Set after the user has seen the possible duplicates. */
  confirmedNotDuplicate: z.boolean().default(false),
});
export const updatePatientBody = z.strictObject({
  ...details,
  /** The version the changes are based on. */
  version: z.int().min(1),
});
/** Searching is a POST, so names and phone numbers stay out of URLs, history and proxy logs. */
export const searchPatientsBody = z.strictObject({
  query: z.string().max(200).default(''),
  /** The last ID of the previous page. */
  after: z.uuid().optional(),
});

export type CreatePatient = z.infer<typeof createPatientBody>;
export type UpdatePatient = z.infer<typeof updatePatientBody>;
export type SearchPatients = z.infer<typeof searchPatientsBody>;
export type PatientDetails = Omit<UpdatePatient, 'version'>;
