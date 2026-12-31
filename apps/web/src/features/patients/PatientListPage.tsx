import { useDeferredValue, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Button, ButtonLink, ErrorAlert, TextField } from '../../components/ui';
import { usePageTitle } from '../../components/usePageTitle';
import { useI18n } from '../../i18n/i18n';
import { PatientSummary } from './PatientSummary';
import { usePatientSearch } from './patients';

const TYPING_PAUSE_MS = 300;

/** Waits for a pause in typing, because every search is recorded. */
function useSettled(value: string): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

export function PatientListPage() {
  const { t, errorText } = useI18n();
  const [text, setText] = useState('');
  const query = useDeferredValue(useSettled(text.trim()));
  const search = usePatientSearch(query);
  const patients = search.data?.pages.flatMap((page) => page.patients) ?? [];
  usePageTitle(t.patients.title);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-slate-900">{t.patients.title}</h1>
        <ButtonLink to="/patients/new">{t.patients.add}</ButtonLink>
      </div>
      <search>
        <TextField
          label={t.patients.search}
          type="search"
          autoComplete="off"
          maxLength={200}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </search>
      {search.isError && (
        <div className="space-y-3">
          <ErrorAlert>{errorText(search.error)}</ErrorAlert>
          <Button variant="secondary" onClick={() => void search.refetch()}>
            {t.tryAgain}
          </Button>
        </div>
      )}
      {search.isPending && <p role="status">{t.loading}</p>}
      {search.isSuccess && patients.length === 0 && (
        <p
          role="status"
          className="rounded-2xl border border-slate-200 bg-white p-6 text-slate-600"
        >
          {query ? t.patients.noMatch : t.patients.empty}
        </p>
      )}
      {patients.length > 0 && (
        <ul
          aria-label={t.patients.title}
          aria-busy={search.isPlaceholderData}
          className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white"
        >
          {patients.map((patient) => (
            <li key={patient.id}>
              <Link
                to={`/patients/${patient.id}`}
                className="block px-5 py-3 hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-teal-700"
              >
                <span className="block font-medium wrap-anywhere text-slate-900">
                  {patient.fullName}
                </span>
                <span className="block text-sm text-slate-600">
                  <PatientSummary patient={patient} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {search.hasNextPage && (
        <Button
          variant="secondary"
          disabled={search.isFetchingNextPage}
          onClick={() => void search.fetchNextPage()}
        >
          {t.patients.more}
        </Button>
      )}
    </>
  );
}
