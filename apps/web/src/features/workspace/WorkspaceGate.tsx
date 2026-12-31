import { useEffect } from 'react';
import { Outlet } from 'react-router';
import { AppLayout } from '../../components/AppLayout';
import { Button, ErrorAlert } from '../../components/ui';
import { useI18n } from '../../i18n/i18n';
import { useSession } from '../auth/session';
import { CreateWorkspace } from './CreateWorkspace';
import { useSelectWorkspace, useWorkspaces, type Workspace } from './workspaces';

/** Shows a page only with a workspace selected; otherwise helps to create or choose one. */
export function WorkspaceGate() {
  const { t, errorText } = useI18n();
  const { data: session } = useSession();
  const workspaces = useWorkspaces();

  if (workspaces.isPending) return <AppLayout>{t.loading}</AppLayout>;
  if (workspaces.isError) {
    return (
      <AppLayout>
        <ErrorAlert>{errorText(workspaces.error)}</ErrorAlert>
        <Button onClick={() => void workspaces.refetch()}>{t.tryAgain}</Button>
      </AppLayout>
    );
  }
  const active = workspaces.data.find(({ id }) => id === session?.activeTenantId);
  return (
    <AppLayout showNavigation={active !== undefined}>
      {active ? (
        <Outlet context={active} />
      ) : workspaces.data.length === 0 ? (
        <CreateWorkspace />
      ) : (
        <ChooseWorkspace workspaces={workspaces.data} />
      )}
    </AppLayout>
  );
}

function ChooseWorkspace({ workspaces }: { workspaces: Workspace[] }) {
  const { t, errorText } = useI18n();
  const { mutate, isPending, error } = useSelectWorkspace(workspaces);
  const only = workspaces.length === 1 ? workspaces[0]?.id : undefined;

  // With a single workspace there is nothing to ask.
  useEffect(() => {
    if (only) mutate(only);
  }, [only, mutate]);

  if (only && !error) return <p role="status">{t.loading}</p>;
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold text-slate-900">{t.chooseWorkspace}</h1>
      {error && <ErrorAlert>{errorText(error)}</ErrorAlert>}
      {workspaces.map(({ id, name }) => (
        <Button
          key={id}
          variant="secondary"
          className="block w-full text-left"
          disabled={isPending}
          onClick={() => mutate(id)}
        >
          {name}
        </Button>
      ))}
    </section>
  );
}
