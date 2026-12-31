import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useLocation } from 'react-router';
import { z } from 'zod';
import { Button, ErrorAlert, TextField } from '../../components/ui';
import { useI18n } from '../../i18n/i18n';
import { hasUnsavedDrafts } from '../prescriptions/draft-saver';
import { AuthLayout, AuthLink } from './AuthLayout';
import { useSignInRequest } from './session';

const schema = z.object({ email: z.string().trim().pipe(z.email()), password: z.string().min(1) });
type Input = z.infer<typeof schema>;

export function SignInPage() {
  const { t, errorText } = useI18n();
  const signIn = useSignInRequest<Input>('/auth/sign-in');
  const { register, handleSubmit, formState } = useForm<Input>({ resolver: zodResolver(schema) });
  const { errors } = formState;
  const state = useLocation().state as { passwordChanged?: boolean } | null;
  const passwordChanged = state?.passwordChanged === true;

  return (
    <AuthLayout title={t.signIn.title}>
      <form
        noValidate
        className="space-y-5"
        // On success the route guard moves on to the start page.
        onSubmit={(event) => void handleSubmit((input) => signIn.mutate(input))(event)}
      >
        {passwordChanged && !signIn.isError && (
          <p role="status" className="rounded-lg bg-teal-50 p-3 text-sm text-teal-900">
            {t.signIn.passwordChanged}
          </p>
        )}
        {hasUnsavedDrafts() && (
          <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
            {t.signIn.unsavedDraft}
          </p>
        )}
        {signIn.isError && <ErrorAlert>{errorText(signIn.error)}</ErrorAlert>}
        <TextField
          label={t.email}
          type="email"
          autoComplete="username"
          error={errors.email && t.errors.emailInvalid}
          {...register('email')}
        />
        <TextField
          label={t.password}
          type="password"
          autoComplete="current-password"
          error={errors.password && t.errors.passwordRequired}
          {...register('password')}
        />
        <Button type="submit" className="w-full" disabled={signIn.isPending}>
          {t.signIn.submit}
        </Button>
      </form>
      <p className="mt-6 text-sm">
        <AuthLink to="/forgot-password">{t.signIn.forgot}</AuthLink>
      </p>
      <p className="mt-3 text-sm text-slate-600">
        {t.signIn.noAccount} <AuthLink to="/register">{t.signIn.register}</AuthLink>
      </p>
    </AuthLayout>
  );
}
