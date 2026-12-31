import type { ReactNode } from 'react';
import { useSession, useSignOut } from '../features/auth/session';
import { useI18n } from '../i18n/i18n';
import { Brand, Button, ErrorAlert, LanguageButton } from './ui';

/** The frame around every page of a signed-in user. */
export function AppLayout({ children }: { children: ReactNode }) {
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
      </header>
      <main className="mx-auto max-w-5xl space-y-6 p-4 py-8">
        {signOut.isError && <ErrorAlert>{errorText(signOut.error)}</ErrorAlert>}
        {children}
      </main>
    </div>
  );
}
