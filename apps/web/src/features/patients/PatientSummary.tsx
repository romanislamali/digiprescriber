import { useI18n } from '../../i18n/i18n';
import { ageOn, showMonths } from './age';
import type { Patient } from './patients';

/** "Female · about 40 years · 01712345678", leaving out what is unknown. */
export function PatientSummary({ patient }: { patient: Patient }) {
  const { t } = useI18n();
  const parts = [
    patient.sex !== 'UNKNOWN' && t.patients.sexes[patient.sex],
    useAgeText(patient),
    patient.phone,
  ];
  return <>{parts.filter(Boolean).join(' · ') || t.patients.noDetails}</>;
}

export function useAgeText({ dateOfBirth, dateOfBirthIsEstimated }: Patient): string | null {
  const { t, number } = useI18n();
  if (!dateOfBirth) return null;
  const age = ageOn(dateOfBirth, new Date());
  const text = showMonths(age)
    ? t.patients.ageWithMonths(number(age.years), number(age.months))
    : t.patients.age(number(age.years));
  return dateOfBirthIsEstimated ? t.patients.about(text) : text;
}
