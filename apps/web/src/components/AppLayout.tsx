import type { ReactNode } from 'react';
import { NavLink } from 'react-router';
import { useSession, useSignOut } from '../features/auth/session';
import { UnsavedNotice } from '../features/prescriptions/UnsavedNotice';
import { useI18n } from '../i18n/i18n';
import { Brand, Button, ErrorAlert, LanguageButton } from './ui';

/** The frame around every page of a signed-in user. */
export function AppLayout({
  children,
  showNavigation = false,
}: {
  children: ReactNode;
  /** Only once a workspace is open. */
  showNavigation?: boolean;
}) {
  const { t, errorText } = useI18n();
  const { data: session } = useSession();
  const signOut = useSignOut();
  return (
    <div className="min-h-dvh bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 p-4">
          <Brand />
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm wrap-anywhere text-slate-600">{session?.user.email}</span>
            <LanguageButton />
            <Button
              variant="secondary"
              onClick={() => signOut.mutate()}
              disabled={signOut.isPending}
            >
              {t.signOut}
            </Button>
          </div>
        </div>
        {showNavigation && (
          <nav aria-label={t.navigation.label} className="mx-auto flex max-w-5xl gap-1 px-2">
            {(
              [
                ['/', t.navigation.dashboard],
                ['/patients', t.navigation.patients],
              ] as const
            ).map(([to, label]) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/'}
                className="flex min-h-11 items-center border-b-2 border-transparent px-3 font-medium text-slate-600 hover:text-slate-900 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-teal-700 aria-[current=page]:border-teal-700 aria-[current=page]:text-teal-800"
              >
                {label}
              </NavLink>
            ))}
          </nav>
        )}
      </header>
      <main className="mx-auto max-w-5xl space-y-6 p-4 py-8">
        {signOut.isError && <ErrorAlert>{errorText(signOut.error)}</ErrorAlert>}
        {showNavigation && (
          <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
            {t.testDataOnly}
          </p>
        )}
        {showNavigation && <UnsavedNotice />}
        {children}
      </main>
    </div>
  );
}
