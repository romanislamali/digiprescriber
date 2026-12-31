import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button, ErrorAlert, TextField } from '../../components/ui';
import { usePageTitle } from '../../components/usePageTitle';
import { useI18n } from '../../i18n/i18n';
import { useCreateWorkspace } from './workspaces';

const name = z.string().trim().min(1).max(200);
const schema = z.object({ displayName: name, name });
type Input = z.infer<typeof schema>;

export function CreateWorkspace() {
  const { t, errorText } = useI18n();
  const create = useCreateWorkspace();
  const { register, handleSubmit, formState } = useForm<Input>({ resolver: zodResolver(schema) });
  const { errors } = formState;
  usePageTitle(t.createWorkspace.title);

  return (
    <section className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
      <h1 className="text-2xl font-semibold text-slate-900">{t.createWorkspace.title}</h1>
      <p className="mt-2 text-slate-600">{t.createWorkspace.intro}</p>
      <form
        noValidate
        className="mt-6 space-y-5"
        onSubmit={(event) => void handleSubmit((input) => create.mutate(input))(event)}
      >
        {create.isError && <ErrorAlert>{errorText(create.error)}</ErrorAlert>}
        <TextField
          label={t.createWorkspace.displayName}
          autoComplete="name"
          maxLength={200}
          error={errors.displayName && t.errors.nameRequired}
          {...register('displayName')}
        />
        <TextField
          label={t.createWorkspace.name}
          hint={t.createWorkspace.nameHint}
          autoComplete="organization"
          maxLength={200}
          error={errors.name && t.errors.nameRequired}
          {...register('name')}
        />
        <Button type="submit" className="w-full" disabled={create.isPending}>
          {t.createWorkspace.submit}
        </Button>
      </form>
    </section>
  );
}
