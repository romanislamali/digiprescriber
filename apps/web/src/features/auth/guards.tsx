import { Navigate, Outlet } from 'react-router';
import { Button, ErrorAlert } from '../../components/ui';
import { useI18n } from '../../i18n/i18n';
import { unsavedDraft } from '../prescriptions/draft-saver';
import { useSession } from './session';

/** Decides what to show. It protects nothing by itself: the API checks every request. */
function SessionGate({ allow }: { allow: 'signed-in' | 'signed-out' }) {
  const { t, errorText } = useI18n();
  const session = useSession();
  if (session.isPending) {
    return (
      <p role="status" className="p-8 text-center text-slate-600">
        {t.loading}
      </p>
    );
  }
  if (session.isError) {
    return (
      <div className="mx-auto max-w-md space-y-4 p-8">
        <ErrorAlert>{errorText(session.error)}</ErrorAlert>
        <Button onClick={() => void session.refetch()}>{t.tryAgain}</Button>
      </div>
    );
  }
  const signedIn = session.data !== null;
  // Back to the draft that was open when the session ended, if it has text that is not saved yet.
  const unsaved = unsavedDraft(session.data?.user.id);
  if (allow === 'signed-in') return signedIn ? <Outlet /> : <Navigate to="/sign-in" replace />;
  return signedIn ? (
    <Navigate to={unsaved ? `/prescriptions/${unsaved.draft.id}` : '/'} replace />
  ) : (
    <Outlet />
  );
}

export const RequireSignedIn = () => <SessionGate allow="signed-in" />;
export const RequireSignedOut = () => <SessionGate allow="signed-out" />;
