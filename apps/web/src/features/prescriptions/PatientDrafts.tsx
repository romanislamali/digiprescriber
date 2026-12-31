import { Link, useNavigate } from 'react-router';
import { Button, ErrorAlert } from '../../components/ui';
import { useI18n } from '../../i18n/i18n';
import { usePatientDrafts, useStartDraft } from './prescriptions';

/** On the patient's page: continue a draft, or start a new visit. */
export function PatientDrafts({ patientId }: { patientId: string }) {
  const { t, errorText, dateTime } = useI18n();
  const navigate = useNavigate();
  const drafts = usePatientDrafts(patientId);
  const start = useStartDraft();
  return (
    <section
      aria-labelledby="drafts"
      className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="drafts" className="text-lg font-semibold text-slate-900">
          {t.prescriptions.drafts}
        </h2>
        <Button
          disabled={start.isPending || start.isSuccess}
          onClick={() =>
            start.mutate(patientId, {
              onSuccess: ({ prescriptionId }) => void navigate(`/prescriptions/${prescriptionId}`),
            })
          }
        >
          {t.prescriptions.start}
        </Button>
      </div>
      <div className="mt-4 space-y-3">
        {start.isError && <ErrorAlert>{errorText(start.error)}</ErrorAlert>}
        {drafts.isPending && <p role="status">{t.loading}</p>}
        {drafts.isError && (
          <>
            <ErrorAlert>{errorText(drafts.error)}</ErrorAlert>
            <Button variant="secondary" onClick={() => void drafts.refetch()}>
              {t.tryAgain}
            </Button>
          </>
        )}
        {drafts.data?.length === 0 && <p className="text-slate-600">{t.prescriptions.none}</p>}
        {drafts.data && drafts.data.length > 0 && (
          <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
            {drafts.data.map(({ id, startedAt, diagnosis }) => (
              <li key={id}>
                <Link
                  to={`/prescriptions/${id}`}
                  className="block px-4 py-3 hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-teal-700"
                >
                  <span className="block font-medium text-slate-900">{dateTime(startedAt)}</span>
                  <span className="line-clamp-2 text-sm wrap-anywhere text-slate-600">
                    {diagnosis || t.prescriptions.noDiagnosis}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
