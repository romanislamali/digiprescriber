import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { setSession, useSession } from '../auth/session';

export interface Workspace {
  id: string;
  name: string;
  displayName: string;
  roles: ('TENANT_OWNER' | 'DOCTOR')[];
}

const workspacesKey = ['workspaces'];

export function useWorkspaces() {
  return useQuery({
    queryKey: workspacesKey,
    queryFn: async () => (await api.get<{ workspaces: Workspace[] }>('/workspaces')).workspaces,
    staleTime: 60_000,
  });
}

/** Remembers the new selection. Data loaded for another workspace is dropped. */
function useActivate() {
  const queryClient = useQueryClient();
  const { data: session } = useSession();
  return (workspaces: Workspace[], id: string) => {
    if (session) setSession(queryClient, { ...session, activeTenantId: id });
    queryClient.setQueryData(workspacesKey, workspaces);
  };
}

export function useCreateWorkspace() {
  const activate = useActivate();
  return useMutation({
    mutationFn: (input: { name: string; displayName: string }) =>
      api.post<{ workspace: Workspace }>('/workspaces', input),
    onSuccess: ({ workspace }) => activate([workspace], workspace.id),
  });
}

export function useSelectWorkspace(workspaces: Workspace[]) {
  const activate = useActivate();
  return useMutation({
    mutationFn: (id: string) => api.post<null>('/workspaces/select', { id }),
    onSuccess: (_, id) => activate(workspaces, id),
  });
}
