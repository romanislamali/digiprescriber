import { useOutletContext } from 'react-router';
import { ButtonLink } from '../../components/ui';
import { usePageTitle } from '../../components/usePageTitle';
import { useI18n } from '../../i18n/i18n';
import type { Workspace } from '../workspace/workspaces';

export function DashboardPage() {
  const { t } = useI18n();
  const workspace = useOutletContext<Workspace>();
  usePageTitle(t.dashboard.title);
  return (
    <>
      <div>
        <p className="wrap-anywhere text-slate-600">{workspace.name}</p>
        <h1 className="mt-1 text-2xl font-semibold wrap-anywhere text-slate-900">
          {t.dashboard.welcome(workspace.displayName)}
        </h1>
      </div>
      <ButtonLink to="/patients">{t.patients.title}</ButtonLink>
      <section aria-labelledby="coming" className="space-y-4">
        <h2 id="coming" className="text-lg font-semibold text-slate-900">
          {t.dashboard.comingTitle}
        </h2>
        <ul className="grid gap-4 sm:grid-cols-2">
          {t.dashboard.coming.map(({ title, body }) => (
            <li key={title} className="rounded-2xl border border-slate-200 bg-white p-5">
              <h3 className="font-semibold text-slate-900">{title}</h3>
              <p className="mt-1 text-sm text-slate-600">{body}</p>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
