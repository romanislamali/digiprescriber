import { describe, expect, it } from 'vitest';
import { cleanText, saveDraftBody } from './draft-input.js';

const medicine = {
  name: '',
  genericName: '',
  strength: '',
  dosage: '',
  route: '',
  frequency: '',
  duration: '',
  quantity: '',
  instructions: '',
  notes: '',
};
const draft = {
  chiefComplaints: '',
  history: '',
  examination: '',
  diagnosis: '',
  investigations: '',
  medicines: [medicine],
  advice: '',
  followUp: '',
  version: 1,
};
const accepts = (change: object) => saveDraftBody.safeParse({ ...draft, ...change }).success;

describe('cleanText', () => {
  it('keeps lines, tabs and spaces as written', () => {
    expect(cleanText('  জ্বর\n\t৩ দিন ')).toBe('  জ্বর\n\t৩ দিন ');
    expect(cleanText('a\r\nb\rc')).toBe('a\nb\nc');
  });
  it('removes what the database cannot store', () => {
    expect(cleanText('a\0b\u000bc\u0085d')).toBe('abcd');
    expect(cleanText('a\ud800b')).toBe('ab');
  });
  it('uses one spelling for Bangla letters', () => {
    expect(cleanText('\u09dc')).toBe(cleanText('\u09a1\u09bc'));
  });
});

describe('saveDraftBody', () => {
  it('accepts a draft with nothing written yet', () => {
    expect(accepts({})).toBe(true);
  });
  it('limits lengths, the number of medicines and their total size', () => {
    expect(accepts({ advice: 'ক'.repeat(4000) })).toBe(true);
    expect(accepts({ advice: 'ক'.repeat(4001) })).toBe(false);
    expect(accepts({ medicines: Array(50).fill(medicine) })).toBe(true);
    expect(accepts({ medicines: Array(51).fill(medicine) })).toBe(false);
    const full = Object.fromEntries(Object.keys(medicine).map((key) => [key, 'ক'.repeat(200)]));
    expect(accepts({ medicines: Array(50).fill(full) })).toBe(false);
  });
  it('reads drafts from before the catalogue', () => {
    const { medicines } = saveDraftBody.parse(draft);
    expect(medicines).toEqual([{ ...medicine, form: '', catalogueId: null }]);
  });
  it('refuses missing and unknown fields', () => {
    expect(accepts({ history: undefined })).toBe(false);
    expect(accepts({ status: 'FINALIZED' })).toBe(false);
    expect(accepts({ medicines: [{ ...medicine, dose: 'x' }] })).toBe(false);
  });
});
