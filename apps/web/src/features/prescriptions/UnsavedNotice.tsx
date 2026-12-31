import { useSyncExternalStore } from 'react';
import { Link, useLocation } from 'react-router';
import { useI18n } from '../../i18n/i18n';
import { getFailingDraft, subscribeToFailingDraft } from './draft-saver';

/** On other pages, says that a draft left behind could not be saved. */
export function UnsavedNotice() {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const saver = useSyncExternalStore(subscribeToFailingDraft, getFailingDraft);
  const path = saver && `/prescriptions/${saver.draft.id}`;
  if (!path || path === pathname) return null;
  return (
    <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
      {t.prescriptions.unsavedElsewhere}{' '}
      <Link to={path} className="font-semibold underline">
        {t.prescriptions.openDraft}
      </Link>
    </p>
  );
}
