import { type ComponentProps, type ReactNode, useId, useState } from 'react';
import { Link } from 'react-router';
import { useI18n } from '../i18n/i18n';

const buttonStyles = {
  primary: 'bg-teal-700 text-white hover:bg-teal-800 disabled:bg-teal-700/60',
  secondary: 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50',
};

const buttonBase =
  'min-h-11 rounded-lg px-4 py-2 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:cursor-progress';

export function Button({
  variant = 'primary',
  className = '',
  ...props
}: ComponentProps<'button'> & { variant?: keyof typeof buttonStyles }) {
  return (
    <button
      type="button"
      className={`${buttonBase} ${buttonStyles[variant]} ${className}`}
      {...props}
    />
  );
}

export function ButtonLink({
  variant = 'primary',
  ...props
}: ComponentProps<typeof Link> & { variant?: keyof typeof buttonStyles }) {
  return <Link className={`inline-block ${buttonBase} ${buttonStyles[variant]}`} {...props} />;
}

interface FieldProps extends ComponentProps<'input'> {
  label: string;
  hint?: string;
  error?: string | undefined;
}

export function TextField({ label, hint, error, type = 'text', ...props }: FieldProps) {
  const { t } = useI18n();
  const id = useId();
  const [revealed, setRevealed] = useState(false);
  const isPassword = type === 'password';
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-slate-800">
        {label}
      </label>
      <div className="relative mt-1.5">
        <input
          id={id}
          type={isPassword && revealed ? 'text' : type}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          className={`block min-h-11 w-full rounded-lg border border-slate-400 bg-white px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-2 focus:outline-teal-700 aria-invalid:border-red-700 ${isPassword ? 'pr-20' : ''}`}
          {...props}
        />
        {isPassword && (
          <button
            type="button"
            aria-pressed={revealed}
            aria-label={`${revealed ? t.hidePassword : t.showPassword}: ${label}`}
            onClick={() => setRevealed(!revealed)}
            className="absolute inset-y-0 right-0 rounded-lg px-3 text-sm font-medium text-teal-800 hover:underline focus-visible:outline-2 focus-visible:outline-teal-700"
          >
            {revealed ? t.hidePassword : t.showPassword}
          </button>
        )}
      </div>
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-sm text-slate-600">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1.5 text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

export function ErrorAlert({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
      {children}
    </p>
  );
}

export function Brand() {
  return (
    <span className="flex items-center gap-2 text-lg font-semibold text-slate-900">
      <svg viewBox="0 0 32 32" aria-hidden="true" className="size-8">
        <rect width="32" height="32" rx="8" className="fill-teal-700" />
        <path
          d="M16 9v14M9 16h14"
          className="stroke-white"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
      </svg>
      DigiPrescriber
    </span>
  );
}

export function LanguageButton() {
  const { t, toggleLanguage } = useI18n();
  return (
    <button
      type="button"
      onClick={toggleLanguage}
      lang={t.switchLanguage === 'English' ? 'en' : 'bn'}
      className="min-h-11 rounded-lg px-3 text-sm font-medium text-teal-800 hover:underline focus-visible:outline-2 focus-visible:outline-teal-700"
    >
      {t.switchLanguage}
    </button>
  );
}
