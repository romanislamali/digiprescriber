import { describe, expect, it } from 'vitest';
import { createPatientBody, normalizePhone } from './patient-input.js';

describe('patient input', () => {
  it.each([
    ['01712-345678', '01712345678'],
    ['+880 1712 345678', '01712345678'],
    ['8801712345678', '01712345678'],
    ['008801712345678', '01712345678'],
    ['০১৭১২৩৪৫৬৭৮', '01712345678'],
    ['+44 20 7946 0000', '+442079460000'],
    ['(02) 55667788', '0255667788'],
  ])('stores the phone number %s as %s', (typed, stored) => {
    expect(normalizePhone(typed)).toBe(stored);
  });

  it('gives a name one spelling, whichever way it was typed', () => {
    const parse = (fullName: string) =>
      createPatientBody.parse({ fullName, sex: 'UNKNOWN', birth: null, phone: null }).fullName;
    expect(parse('  বড়\n  মিয়া ')).toBe(parse('বড় মিয়া'));
  });
});
