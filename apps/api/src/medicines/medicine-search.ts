import { z } from 'zod';
import { latinDigits } from '../common/latin-digits.js';

const MAX_WORDS = 8;

/** Sent in the body, so what a doctor looks up stays out of URLs and proxy logs. */
export const searchMedicinesBody = z.strictObject({ query: z.string().max(200) });
export type SearchMedicines = z.infer<typeof searchMedicinesBody>;

/** Splits like the database does for its search text. A single character is too little to search. */
export function searchWords(query: string): string[] {
  const words = latinDigits(query)
    .toLowerCase()
    .split(/[^a-z0-9.]+/)
    .filter(Boolean)
    .slice(0, MAX_WORDS);
  return words.join('').length < 2 ? [] : words;
}
