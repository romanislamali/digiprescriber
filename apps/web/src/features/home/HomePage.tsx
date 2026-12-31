import { Brand, Button, ErrorAlert, LanguageButton } from '../../components/ui';
import { usePageTitle } from '../../components/usePageTitle';
import { useI18n } from '../../i18n/i18n';
import { useSession, useSignOut } from '../auth/session';

export function HomePage() {
  const { t, errorText } = useI18n();
  const { data: user } = useSession();
  const signOut = useSignOut();
  usePageTitle(t.home.title);
  return (
    <div className="min-h-dvh bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 p-4">
          <Brand />
          <div className="flex items-center gap-2">
            <LanguageButton />
            <Button
              variant="secondary"
              onClick={() => signOut.mutate()}
              disabled={signOut.isPending}
            >
              {t.home.signOut}
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl space-y-6 p-4 py-8">
        {signOut.isError && <ErrorAlert>{errorText(signOut.error)}</ErrorAlert>}
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">{t.home.title}</h1>
          <p className="mt-1 wrap-anywhere text-slate-600">
            {t.home.signedInAs(user?.email ?? '')}
          </p>
        </div>
        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="text-lg font-semibold text-slate-900">{t.home.nextTitle}</h2>
          <p className="mt-2 max-w-prose text-slate-600">{t.home.nextBody}</p>
        </section>
      </main>
    </div>
  );
}
