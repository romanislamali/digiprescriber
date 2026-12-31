import { zodResolver } from '@hookform/resolvers/zod';
import { type UseMutationResult, useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { z } from 'zod';
import { Button, ErrorAlert, TextField } from '../../components/ui';
import { useI18n } from '../../i18n/i18n';
import { api, ApiError } from '../../lib/api';
import { AuthLayout, AuthLink } from './AuthLayout';
import { useChangeUser, useSignInRequest } from './session';

const schema = z.object({ password: z.string().refine((value) => [...value].length >= 12) });
type Input = z.infer<typeof schema>;
type LinkInput = Input & { token: string };

/** Opened from an emailed link with a one-time token in the URL fragment. */
function NewPasswordPage<Result>({
  request,
  onDone,
  text,
  newLinkPath,
}: {
  request: UseMutationResult<Result, Error, LinkInput>;
  onDone: () => void;
  text: { title: string; intro: string; submit: string };
  newLinkPath: string;
}) {
  const { t, errorText } = useI18n();
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('token'));
  const { register, handleSubmit, formState } = useForm<Input>({ resolver: zodResolver(schema) });

  // Keeps the token out of the address bar and the browser history.
  useEffect(() => {
    window.history.replaceState(window.history.state, '', window.location.pathname);
  }, []);

  const linkRefused = request.error instanceof ApiError && request.error.code === 'INVALID_LINK';
  if (!token || linkRefused) {
    return (
      <AuthLayout title={t.newPassword.brokenTitle} intro={t.newPassword.brokenBody}>
        <AuthLink to={newLinkPath}>{t.newPassword.newLink}</AuthLink>
      </AuthLayout>
    );
  }

  const submit = ({ password }: Input) =>
    request.mutate({ token, password }, { onSuccess: onDone });
  return (
    <AuthLayout title={text.title} intro={text.intro}>
      <form noValidate className="space-y-5" onSubmit={(event) => void handleSubmit(submit)(event)}>
        {request.isError && <ErrorAlert>{errorText(request.error)}</ErrorAlert>}
        <TextField
          label={t.password}
          type="password"
          autoComplete="new-password"
          hint={t.newPassword.hint}
          error={formState.errors.password && t.errors.passwordShort}
          {...register('password')}
        />
        <Button type="submit" className="w-full" disabled={request.isPending}>
          {text.submit}
        </Button>
      </form>
    </AuthLayout>
  );
}

export function CompleteRegistrationPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    <NewPasswordPage
      request={useSignInRequest<LinkInput>('/auth/complete-registration')}
      onDone={() => void navigate('/', { replace: true })}
      text={t.complete}
      newLinkPath="/register"
    />
  );
}

export function ResetPasswordPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const changeUser = useChangeUser();
  const request = useMutation({
    mutationFn: (input: LinkInput) => api.post<null>('/auth/reset-password', input),
    onSuccess: () => changeUser(null), // the API ended every session
  });
  return (
    <NewPasswordPage
      request={request}
      onDone={() => void navigate('/sign-in', { replace: true, state: { passwordChanged: true } })}
      text={t.reset}
      newLinkPath="/forgot-password"
    />
  );
}
