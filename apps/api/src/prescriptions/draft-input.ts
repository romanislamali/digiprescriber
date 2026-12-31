import { z } from 'zod';

const SECTION_LENGTH = 4000;
const MAX_MEDICINES = 50;
/** The database allows 200,000 bytes, counting some spaces that JSON.stringify leaves out. */
const MAX_MEDICINES_BYTES = 190_000;

/**
 * Keeps what the doctor wrote, including spaces and lines. Only removes characters that PostgreSQL
 * cannot store or nobody can see, which pasted text sometimes contains.
 */
export const cleanText = (text: string) =>
  text
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[^\P{Cc}\n\t]|\p{Cs}/gu, '');

const text = (length: number) =>
  z.string().max(length).transform(cleanText).pipe(z.string().max(length));

/** All free text, and all may be empty: autosave has to accept a half-written line. */
const medicine = z.strictObject({
  name: text(200),
  genericName: text(200),
  form: text(200).default(''), // drafts written before the catalogue have neither of these
  /** The product that was picked. The text is what counts; this is checked when finalizing. */
  catalogueId: z.uuid().nullable().default(null),
  strength: text(200),
  dosage: text(200),
  route: text(200),
  frequency: text(200),
  duration: text(200),
  quantity: text(200),
  instructions: text(500),
  notes: text(500),
});

export const draftContent = z.strictObject({
  chiefComplaints: text(SECTION_LENGTH),
  history: text(SECTION_LENGTH),
  examination: text(SECTION_LENGTH),
  diagnosis: text(SECTION_LENGTH),
  investigations: text(SECTION_LENGTH),
  /** In the doctor's order. */
  medicines: z
    .array(medicine)
    .max(MAX_MEDICINES)
    .refine((list) => Buffer.byteLength(JSON.stringify(list)) <= MAX_MEDICINES_BYTES),
  advice: text(SECTION_LENGTH),
  followUp: text(SECTION_LENGTH),
});

/** The version the changes are based on. */
const version = z.int().min(1);

export const startDraftBody = z.strictObject({ patientId: z.uuid() });
export const saveDraftBody = draftContent.extend({ version });
export const discardDraftBody = z.strictObject({ version });

export type DraftContent = z.infer<typeof draftContent>;
export type StartDraft = z.infer<typeof startDraftBody>;
export type SaveDraft = z.infer<typeof saveDraftBody>;
export type DiscardDraft = z.infer<typeof discardDraftBody>;
