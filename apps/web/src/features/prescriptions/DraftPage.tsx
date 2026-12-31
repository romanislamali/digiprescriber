import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button, ErrorAlert } from '../../components/ui';
import { usePageTitle } from '../../components/usePageTitle';
import { useI18n } from '../../i18n/i18n';
import { ApiError } from '../../lib/api';
import { setSession, useSession } from '../auth/session';
import { PatientSummary } from '../patients/PatientSummary';
import { DraftSaver, type SaverState, unsavedDraft } from './draft-saver';
import { MedicineList } from './MedicineList';
import {
  type DraftContent,
  LEFT_SECTIONS,
  type Medicine,
  MEDICINE_FIELDS,
  RIGHT_SECTIONS,
  type TextSection,
  useDraft,
} from './prescriptions';

export function DraftPage() {
  const { id = '' } = useParams();
  return <OpenDraft key={id} id={id} />;
}

/** Continues with text that is not saved yet, or loads the draft. */
function OpenDraft({ id }: { id: string }) {
  const { t, errorText } = useI18n();
  const queryClient = useQueryClient();
  const { data: session } = useSession();
  const userId = session?.user.id ?? '';
  const [kept] = useState(() => unsavedDraft(userId, id));
  const { data, error, refetch } = useDraft(id, !kept);
  usePageTitle(t.prescriptions.draft); // no name: titles are kept in the browser history

  if (kept) return <Editor create={() => kept} />;
  if (data) {
    const endSession = () => setSession(queryClient, null);
    return <Editor create={() => new DraftSaver(data, userId, endSession)} />;
  }
  if (!error) return <p role="status">{t.loading}</p>;
  const missing = error instanceof ApiError && [400, 404].includes(error.status);
  return (
    <div className="space-y-4">
      <ErrorAlert>{missing ? t.prescriptions.notFound : errorText(error)}</ErrorAlert>
      {!missing && <Button onClick={() => void refetch()}>{t.tryAgain}</Button>}
    </div>
  );
}

function Editor({ create }: { create: () => DraftSaver }) {
  const { t, dateTime } = useI18n();
  const [saver] = useState(create);
  const state = useSyncExternalStore(saver.subscribe, saver.getState);
  const { content, status } = state;
  const { patient, startedAt } = saver.draft;
  // The medicine rows keep their own keys, so they start again when the other text is chosen.
  const [round, setRound] = useState(0);

  useEffect(() => {
    saver.flush(); // text kept from before signing in again
    const saveWhenHidden = () => {
      if (document.visibilityState === 'hidden') saver.flush();
    };
    document.addEventListener('visibilitychange', saveWhenHidden);
    return () => {
      document.removeEventListener('visibilitychange', saveWhenHidden);
      saver.flush();
    };
  }, [saver]);

  const section = (name: TextSection) => (
    <Section
      key={name}
      name={name}
      value={content[name]}
      onChange={(value) => saver.change({ [name]: value })}
    />
  );

  return (
    <div className="space-y-4">
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2">
        <strong className="text-amber-950">{t.prescriptions.draftNotice}</strong>
        <SaveState state={state} onRetry={() => saver.flush()} />
      </div>

      {status === 'conflict' && state.theirs && (
        <Conflict
          mine={content}
          theirs={state.theirs.content}
          onChoose={(choice) => {
            saver.resolve(choice);
            setRound(round + 1);
          }}
        />
      )}

      <article className="rounded-2xl border border-slate-200 bg-white">
        <header className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b border-slate-200 px-5 py-4">
          <div>
            <h1 className="text-xl font-semibold wrap-anywhere text-slate-900">
              <Link to={`/patients/${patient.id}`} className="hover:underline">
                {patient.fullName}
              </Link>
            </h1>
            <p className="text-sm text-slate-600">
              <PatientSummary patient={patient} />
            </p>
          </div>
          <p className="text-sm text-slate-600">{dateTime(startedAt)}</p>
        </header>
        <div className="grid lg:grid-cols-[1fr_2fr]">
          <div className="space-y-4 border-slate-200 p-5 max-lg:border-b lg:border-r">
            {LEFT_SECTIONS.map(section)}
          </div>
          <div className="space-y-5 p-5">
            <MedicineList
              key={round}
              medicines={content.medicines}
              onChange={(medicines) => saver.change({ medicines })}
            />
            {RIGHT_SECTIONS.map(section)}
          </div>
        </div>
      </article>

      <Discard saver={saver} />
    </div>
  );
}

function Section({
  name,
  value,
  onChange,
}: {
  name: TextSection;
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const { short, label } = t.prescriptions.sections[name];
  return (
    <div>
      <label htmlFor={id} className="block font-semibold text-teal-800">
        {short && <abbr className="mr-2 no-underline">{short}</abbr>}
        <span className={short ? 'text-sm font-medium text-slate-600' : ''}>{label}</span>
      </label>
      <textarea
        id={id}
        rows={2}
        maxLength={4000}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 block field-sizing-content min-h-16 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-2 focus:outline-teal-700"
      />
    </div>
  );
}

function SaveState({ state, onRetry }: { state: SaverState; onRetry: () => void }) {
  const { t, errorText } = useI18n();
  const { status, error } = state;
  const failed = status === 'failed' || status === 'conflict';
  const gone = error instanceof ApiError && error.status === 404;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <p role="status" className={failed ? 'font-semibold text-red-800' : 'text-slate-700'}>
        {t.prescriptions.status[status]}
        {status === 'failed' && ` ${gone ? t.prescriptions.notFound : errorText(error)}`}
      </p>
      {status === 'failed' && (
        <Button variant="secondary" onClick={onRetry}>
          {t.tryAgain}
        </Button>
      )}
    </div>
  );
}

const medicineLine = (medicine: Medicine) =>
  MEDICINE_FIELDS.map((field) => medicine[field])
    .filter(Boolean)
    .join(' · ');
const asText = (content: DraftContent, section: keyof DraftContent) =>
  section === 'medicines' ? content.medicines.map(medicineLine).join('\n') : content[section];

/** Shows only the sections that differ, so the doctor can see what each choice would lose. */
function Conflict({
  mine,
  theirs,
  onChoose,
}: {
  mine: DraftContent;
  theirs: DraftContent;
  onChoose: (choice: 'mine' | 'theirs') => void;
}) {
  const { t } = useI18n();
  const sections = [...LEFT_SECTIONS, 'medicines' as const, ...RIGHT_SECTIONS].filter(
    (section) => asText(mine, section) !== asText(theirs, section),
  );
  return (
    <section role="alert" className="rounded-lg border border-red-300 bg-red-50 p-4">
      <h2 className="font-semibold text-red-900">{t.prescriptions.conflict.title}</h2>
      <p className="mt-1 text-sm text-red-900">{t.prescriptions.conflict.body}</p>
      <dl className="mt-3 space-y-3">
        {sections.map((section) => (
          <div key={section}>
            <dt className="text-sm font-semibold text-slate-900">
              {section === 'medicines'
                ? t.prescriptions.medicines
                : t.prescriptions.sections[section].label}
            </dt>
            <dd className="mt-1 grid gap-2 sm:grid-cols-2">
              {([mine, theirs] as const).map((content, index) => (
                <div key={index} className="rounded border border-slate-200 bg-white p-2 text-sm">
                  <p className="text-xs font-medium text-slate-600">
                    {index === 0 ? t.prescriptions.conflict.mine : t.prescriptions.conflict.theirs}
                  </p>
                  <p className="wrap-anywhere whitespace-pre-wrap text-slate-900">
                    {asText(content, section) || t.prescriptions.conflict.empty}
                  </p>
                </div>
              ))}
            </dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button onClick={() => onChoose('mine')}>{t.prescriptions.conflict.keepMine}</Button>
        <Button variant="secondary" onClick={() => onChoose('theirs')}>
          {t.prescriptions.conflict.useTheirs}
        </Button>
      </div>
    </section>
  );
}

function Discard({ saver }: { saver: DraftSaver }) {
  const { t, errorText } = useI18n();
  const navigate = useNavigate();
  const [step, setStep] = useState<'closed' | 'asking' | 'working'>('closed');
  const [error, setError] = useState<unknown>(null);

  const discard = async () => {
    setStep('working');
    setError(null);
    try {
      await saver.discard();
      await navigate(`/patients/${saver.draft.patient.id}`, { replace: true });
    } catch (failure) {
      setError(failure);
      setStep('closed');
    }
  };

  return (
    <div className="space-y-3">
      {error !== null && <ErrorAlert>{errorText(error)}</ErrorAlert>}
      {step === 'closed' ? (
        <Button variant="secondary" onClick={() => setStep('asking')}>
          {t.prescriptions.discard}
        </Button>
      ) : (
        <div
          role="group"
          aria-label={t.prescriptions.discard}
          className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-300 bg-white p-4"
        >
          <p className="mr-auto text-slate-800">{t.prescriptions.discardQuestion}</p>
          <Button disabled={step === 'working'} onClick={() => void discard()}>
            {t.prescriptions.discardConfirm}
          </Button>
          <Button
            variant="secondary"
            disabled={step === 'working'}
            onClick={() => setStep('closed')}
          >
            {t.prescriptions.discardCancel}
          </Button>
        </div>
      )}
    </div>
  );
}
