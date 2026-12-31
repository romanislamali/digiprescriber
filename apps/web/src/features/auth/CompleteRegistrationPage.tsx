import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { z } from 'zod';
import { Button, ErrorAlert, TextField } from '../../components/ui';
import { useI18n } from '../../i18n/i18n';
import { ApiError } from '../../lib/api';
import { AuthLayout, AuthLink } from './AuthLayout';
import { useSignInRequest } from './session';

const schema = z.object({ password: z.string().refine((value) => [...value].length >= 12) });
type Input = z.infer<typeof schema>;

export function CompleteRegistrationPage() {
  const { t, errorText } = useI18n();
  const navigate = useNavigate();
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('token'));
  const complete = useSignInRequest<Input & { token: string }>('/auth/complete-registration');
  const { register, handleSubmit, formState } = useForm<Input>({ resolver: zodResolver(schema) });

  // Keeps the one-time token out of the address bar and the browser history.
  useEffect(() => {
    window.history.replaceState(window.history.state, '', window.location.pathname);
  }, []);

  const linkRefused = complete.error instanceof ApiError && complete.error.code === 'INVALID_LINK';
  if (!token || linkRefused) {
    return (
      <AuthLayout title={t.complete.brokenTitle} intro={t.complete.brokenBody}>
        <AuthLink to="/register">{t.complete.newLink}</AuthLink>
      </AuthLayout>
    );
  }

  const submit = ({ password }: Input) =>
    complete.mutate(
      { token, password },
      { onSuccess: () => void navigate('/', { replace: true }) },
    );

  return (
    <AuthLayout title={t.complete.title} intro={t.complete.intro}>
      <form noValidate className="space-y-5" onSubmit={(event) => void handleSubmit(submit)(event)}>
        {complete.isError && <ErrorAlert>{errorText(complete.error)}</ErrorAlert>}
        <TextField
          label={t.password}
          type="password"
          autoComplete="new-password"
          hint={t.complete.hint}
          error={formState.errors.password && t.errors.passwordShort}
          {...register('password')}
        />
        <Button type="submit" className="w-full" disabled={complete.isPending}>
          {t.complete.submit}
        </Button>
      </form>
    </AuthLayout>
  );
}
