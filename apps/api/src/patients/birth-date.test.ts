import { describe, expect, it } from 'vitest';
import { ageOn, birthDateFromAge, todayIn } from './birth-date.js';

describe('birth dates', () => {
  it('uses the date in Bangladesh, which is ahead of UTC', () => {
    expect(todayIn('Asia/Dhaka', new Date('2026-12-31T19:00:00Z'))).toBe('2027-01-01');
  });

  it.each([
    [{ years: 40 }, '2026-06-15', '1986-06-15'],
    [{ years: 0, months: 8 }, '2026-06-15', '2025-10-15'],
    [{ years: 2, months: 6 }, '2026-06-15', '2023-12-15'],
    [{ years: 1 }, '2024-02-29', '2023-02-28'],
    [{ years: 0, months: 1 }, '2026-03-31', '2026-02-28'],
    [{ years: 0 }, '2026-06-15', '2026-06-15'],
  ])('estimates %j on %s as %s', (age, today, expected) => {
    expect(birthDateFromAge(age, today)).toBe(expected);
    expect(ageOn(expected, today)).toEqual({ months: 0, ...age });
  });

  it.each([
    ['1986-06-16', '2026-06-15', { years: 39, months: 11 }],
    ['1986-06-15', '2026-06-15', { years: 40, months: 0 }],
    ['2024-02-29', '2025-02-28', { years: 1, months: 0 }],
    ['2026-01-31', '2026-02-27', { years: 0, months: 0 }],
  ])('counts completed months from %s to %s', (birth, today, expected) => {
    expect(ageOn(birth, today)).toEqual(expected);
  });
});
