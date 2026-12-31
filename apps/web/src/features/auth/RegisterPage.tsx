import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button, ErrorAlert, TextField } from '../../components/ui';
import { useI18n } from '../../i18n/i18n';
import { api } from '../../lib/api';
import { AuthLayout, AuthLink } from './AuthLayout';

const schema = z.object({ email: z.string().trim().pipe(z.email()) });
type Input = z.infer<typeof schema>;

export function RegisterPage() {
  const { t, errorText } = useI18n();
  const request = useMutation({
    mutationFn: (input: Input) => api.post('/auth/register', input),
  });
  const { register, handleSubmit, formState } = useForm<Input>({ resolver: zodResolver(schema) });

  if (request.isSuccess) {
    return (
      <AuthLayout title={t.emailSent.title}>
        <div className="space-y-4 text-slate-700">
          <p role="status" className="wrap-anywhere">
            {t.emailSent.body(request.variables.email)}
          </p>
          <p className="text-sm text-slate-600">{t.emailSent.hint}</p>
          <Button variant="secondary" className="w-full" onClick={() => request.reset()}>
            {t.emailSent.again}
          </Button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title={t.register.title} intro={t.register.intro}>
      <form
        noValidate
        className="space-y-5"
        onSubmit={(event) => void handleSubmit((input) => request.mutate(input))(event)}
      >
        {request.isError && <ErrorAlert>{errorText(request.error)}</ErrorAlert>}
        <TextField
          label={t.email}
          type="email"
          autoComplete="email"
          error={formState.errors.email && t.errors.emailInvalid}
          {...register('email')}
        />
        <Button type="submit" className="w-full" disabled={request.isPending}>
          {t.register.submit}
        </Button>
      </form>
      <p className="mt-6 text-sm text-slate-600">
        {t.register.haveAccount} <AuthLink to="/sign-in">{t.register.signIn}</AuthLink>
      </p>
    </AuthLayout>
  );
}
