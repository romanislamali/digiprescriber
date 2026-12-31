import { zodResolver } from '@hookform/resolvers/zod';
import type { ReactNode } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { Button, TextField } from '../../components/ui';
import { useI18n } from '../../i18n/i18n';
import { latinDigits } from '../../lib/digits';
import { ageOn, showMonths } from './age';
import { type Patient, type PatientInput, SEXES } from './patients';

const digits = (max: number) =>
  z
    .string()
    .transform((text) => latinDigits(text).trim())
    .refine((text) => text === '' || (/^\d{1,3}$/.test(text) && Number(text) <= max));

const schema = z
  .object({
    fullName: z.string().trim().min(1).max(200),
    sex: z.enum(SEXES),
    birthKind: z.enum(['none', 'age', 'date']),
    years: digits(130),
    months: digits(11),
    date: z.string(),
    phone: z
      .string()
      .trim()
      .refine(
        (text) => text === '' || /^\+?\d{5,15}$/.test(latinDigits(text).replace(/[\s().-]/g, '')),
      ),
  })
  .superRefine(({ birthKind, years, months, date }, context) => {
    if (birthKind === 'age' && !years && !months) {
      context.addIssue({ code: 'custom', path: ['years'], message: 'required' });
    }
    if (birthKind === 'date' && !date) {
      context.addIssue({ code: 'custom', path: ['date'], message: 'required' });
    }
  });
type Values = z.infer<typeof schema>;

function valuesOf(patient?: Patient): Values {
  const birthDate = patient?.dateOfBirth ?? null;
  const estimated = patient?.dateOfBirthIsEstimated === true;
  const age = birthDate && estimated ? ageOn(birthDate, new Date()) : null;
  return {
    fullName: patient?.fullName ?? '',
    sex: patient?.sex ?? 'UNKNOWN',
    birthKind: birthDate ? (estimated ? 'age' : 'date') : patient ? 'none' : 'age',
    years: age ? String(age.years) : '',
    months: age && showMonths(age) ? String(age.months) : '',
    date: birthDate && !estimated ? birthDate : '',
    phone: patient?.phone ?? '',
  };
}

function birthOf({ birthKind, years, months, date }: Values): PatientInput['birth'] {
  if (birthKind === 'date') return { kind: 'date', date };
  if (birthKind === 'none') return null;
  return { kind: 'age', years: Number(years), ...(months && { months: Number(months) }) };
}

export function PatientForm({
  patient,
  submitLabel,
  isSaving,
  onSave,
  children,
}: {
  patient?: Patient;
  submitLabel: string;
  isSaving: boolean;
  onSave: (input: PatientInput) => void;
  /** Shown above the fields, for errors and warnings. */
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const { register, handleSubmit, control, formState } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: valuesOf(patient),
  });
  const { errors } = formState;
  const birthKind = useWatch({ control, name: 'birthKind' });

  const save = (values: Values) =>
    onSave({
      fullName: values.fullName,
      sex: values.sex,
      birth: birthOf(values),
      phone: values.phone || null,
    });

  return (
    <form noValidate className="space-y-6" onSubmit={(event) => void handleSubmit(save)(event)}>
      {children}
      {/* autoComplete is off: on a shared computer the browser would suggest other patients. */}
      <TextField
        label={t.patients.fullName}
        autoComplete="off"
        maxLength={200}
        error={errors.fullName && t.errors.nameRequired}
        {...register('fullName')}
      />
      <Choices
        legend={t.patients.sex}
        options={SEXES.map((sex) => ({ value: sex, label: t.patients.sexes[sex] }))}
        inputProps={register('sex')}
      />
      <div className="space-y-4">
        <Choices
          legend={t.patients.birth}
          options={(['age', 'date', 'none'] as const).map((kind) => ({
            value: kind,
            label: t.patients.birthKinds[kind],
          }))}
          inputProps={register('birthKind')}
        />
        {birthKind === 'age' && (
          <div className="grid grid-cols-2 gap-4">
            <TextField
              label={t.patients.years}
              inputMode="numeric"
              autoComplete="off"
              error={errors.years && t.errors.ageInvalid}
              {...register('years')}
            />
            <TextField
              label={t.patients.months}
              hint={t.patients.monthsHint}
              inputMode="numeric"
              autoComplete="off"
              error={errors.months && t.errors.monthsInvalid}
              {...register('months')}
            />
          </div>
        )}
        {birthKind === 'date' && (
          <TextField
            label={t.patients.dateOfBirth}
            type="date"
            autoComplete="off"
            error={errors.date && t.errors.dateInvalid}
            {...register('date')}
          />
        )}
      </div>
      <TextField
        label={t.patients.phoneOptional}
        type="tel"
        autoComplete="off"
        maxLength={40}
        error={errors.phone && t.errors.phoneInvalid}
        {...register('phone')}
      />
      <Button type="submit" disabled={isSaving}>
        {submitLabel}
      </Button>
    </form>
  );
}

function Choices({
  legend,
  options,
  inputProps,
}: {
  legend: string;
  options: { value: string; label: string }[];
  inputProps: React.ComponentProps<'input'>;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium text-slate-800">{legend}</legend>
      <div className="mt-1.5 flex flex-wrap gap-2">
        {options.map(({ value, label }) => (
          <label
            key={value}
            className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-slate-800 has-checked:border-teal-700 has-checked:bg-teal-50 has-focus-visible:outline-2 has-focus-visible:outline-teal-700"
          >
            <input type="radio" value={value} className="accent-teal-700" {...inputProps} />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
