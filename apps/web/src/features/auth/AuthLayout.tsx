import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Brand, LanguageButton } from '../../components/ui';
import { usePageTitle } from '../../components/usePageTitle';
import { useI18n } from '../../i18n/i18n';

export function AuthLayout({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: string;
  children: ReactNode;
}) {
  const { t } = useI18n();
  usePageTitle(title);
  return (
    <div className="flex min-h-dvh flex-col bg-slate-50">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between p-4">
        <Brand />
        <LanguageButton />
      </header>
      <main className="mx-auto w-full max-w-md flex-1 px-4 py-8 sm:py-16">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <h1 className="text-2xl font-semibold text-slate-900">{title}</h1>
          {intro && <p className="mt-2 text-slate-600">{intro}</p>}
          <div className="mt-6">{children}</div>
        </div>
        <p className="mt-6 text-center text-sm text-slate-600">{t.tagline}</p>
      </main>
    </div>
  );
}

export function AuthLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="font-medium text-teal-800 underline underline-offset-2">
      {children}
    </Link>
  );
}
