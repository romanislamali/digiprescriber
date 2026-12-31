import type { ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button, ButtonLink, ErrorAlert } from '../../components/ui';
import { usePageTitle } from '../../components/usePageTitle';
import { useI18n } from '../../i18n/i18n';
import { ApiError } from '../../lib/api';
import { PatientDrafts } from '../prescriptions/PatientDrafts';
import { PatientForm } from './PatientForm';
import { PatientSummary, useAgeText } from './PatientSummary';
import {
  type Patient,
  type PatientInput,
  useCreatePatient,
  usePatient,
  useUpdatePatient,
} from './patients';

const card = 'mt-4 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8';

function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="font-medium text-teal-800 underline underline-offset-2">
      {children}
    </Link>
  );
}

const duplicatesIn = (error: unknown): Patient[] | null =>
  error instanceof ApiError && error.code === 'POSSIBLE_DUPLICATE'
    ? (error.details as { patients: Patient[] }).patients
    : null;

export function NewPatientPage() {
  const { t, errorText } = useI18n();
  const navigate = useNavigate();
  const create = useCreatePatient();
  const duplicates = duplicatesIn(create.error);
  usePageTitle(t.patients.add);

  const save = (input: PatientInput, confirmedNotDuplicate = false) =>
    create.mutate(
      { ...input, confirmedNotDuplicate },
      { onSuccess: ({ patient }) => void navigate(`/patients/${patient.id}`, { replace: true }) },
    );

  return (
    <>
      <BackLink to="/patients">{t.patients.backToList}</BackLink>
      <section className={`max-w-2xl ${card}`}>
        <h1 className="mb-6 text-2xl font-semibold text-slate-900">{t.patients.add}</h1>
        <PatientForm
          submitLabel={t.patients.save}
          isSaving={create.isPending}
          onSave={(input) => save(input)}
        >
          {create.isError && !duplicates && <ErrorAlert>{errorText(create.error)}</ErrorAlert>}
          {duplicates && (
            <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-4">
              <p className="font-medium text-amber-950">{t.patients.duplicateTitle}</p>
              <ul className="mt-2 space-y-2">
                {duplicates.map((patient) => (
                  <li key={patient.id} className="text-sm text-slate-700">
                    <BackLink to={`/patients/${patient.id}`}>{patient.fullName}</BackLink>
                    <span className="block">
                      <PatientSummary patient={patient} />
                    </span>
                  </li>
                ))}
              </ul>
              {/* Saves exactly what was checked. Later edits need the main button, and a new check. */}
              <Button
                variant="secondary"
                className="mt-3"
                onClick={() => create.variables && save(create.variables, true)}
              >
                {t.patients.addAnyway(create.variables?.fullName ?? '')}
              </Button>
            </div>
          )}
        </PatientForm>
      </section>
    </>
  );
}

/** Loads the patient named in the address, or explains why it cannot be shown. */
function WithPatient({ children }: { children: (patient: Patient) => ReactNode }) {
  const { t, errorText } = useI18n();
  const { id = '' } = useParams();
  const { data, error, isPending, refetch } = usePatient(id);
  if (isPending) return <p role="status">{t.loading}</p>;
  if (!error) return children(data);
  const missing = error instanceof ApiError && [400, 404].includes(error.status);
  return (
    <div className="space-y-4">
      <ErrorAlert>{missing ? t.patients.notFound : errorText(error)}</ErrorAlert>
      {missing ? (
        <BackLink to="/patients">{t.patients.backToList}</BackLink>
      ) : (
        <Button onClick={() => void refetch()}>{t.tryAgain}</Button>
      )}
    </div>
  );
}

export const PatientPage = () => (
  <WithPatient>{(patient) => <PatientDetails patient={patient} />}</WithPatient>
);
export const EditPatientPage = () => (
  <WithPatient>{(patient) => <EditPatient patient={patient} />}</WithPatient>
);

function PatientDetails({ patient }: { patient: Patient }) {
  const { t, date } = useI18n();
  const age = useAgeText(patient);
  // Not the patient's name: page titles are kept in the browser history.
  usePageTitle(t.patients.one);
  const rows = [
    [t.patients.sex, t.patients.sexes[patient.sex]],
    [t.patients.ageLabel, age],
    [
      t.patients.dateOfBirth,
      patient.dateOfBirth && !patient.dateOfBirthIsEstimated ? date(patient.dateOfBirth) : null,
    ],
    [t.patients.phone, patient.phone],
  ];
  return (
    <>
      <BackLink to="/patients">{t.patients.backToList}</BackLink>
      <section className={card}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="text-2xl font-semibold wrap-anywhere text-slate-900">
            {patient.fullName}
          </h1>
          <ButtonLink to={`/patients/${patient.id}/edit`} variant="secondary">
            {t.patients.edit}
          </ButtonLink>
        </div>
        <dl className="mt-6 grid gap-4 sm:grid-cols-2">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-slate-600">{label}</dt>
              <dd className="text-slate-900">{value ?? t.patients.notRecorded}</dd>
            </div>
          ))}
        </dl>
      </section>
      <PatientDrafts patientId={patient.id} />
    </>
  );
}

function EditPatient({ patient }: { patient: Patient }) {
  const { t, errorText } = useI18n();
  const navigate = useNavigate();
  const update = useUpdatePatient(patient.id);
  usePageTitle(t.patients.edit);
  const back = `/patients/${patient.id}`;
  return (
    <>
      <BackLink to={back}>{t.patients.backToPatient}</BackLink>
      <section className={`max-w-2xl ${card}`}>
        <h1 className="mb-6 text-2xl font-semibold text-slate-900">{t.patients.edit}</h1>
        <PatientForm
          patient={patient}
          submitLabel={t.patients.saveChanges}
          isSaving={update.isPending}
          onSave={(input) =>
            update.mutate(
              { ...input, version: patient.version },
              { onSuccess: () => void navigate(back, { replace: true }) },
            )
          }
        >
          {update.isError && <ErrorAlert>{errorText(update.error)}</ErrorAlert>}
        </PatientForm>
      </section>
    </>
  );
}
