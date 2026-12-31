import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../lib/api';
import { keepOnlyDraftsOf, saveUnsavedDrafts } from '../prescriptions/draft-saver';

export interface User {
  id: string;
  email: string;
}
export interface Session {
  user: User;
  activeTenantId: string | null;
}

const sessionKey = ['session'];

/** `null` means nobody is signed in. The session itself is in a cookie that scripts cannot read. */
export function useSession() {
  return useQuery({
    queryKey: sessionKey,
    queryFn: async (): Promise<Session | null> => {
      try {
        return await api.get<Session>('/auth/session');
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 60_000,
  });
}

/** Drops everything loaded so far. The session entry is replaced, not removed: open pages watch it. */
export function setSession(queryClient: QueryClient, session: Session | null): void {
  if (session) keepOnlyDraftsOf(session.user.id);
  queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== sessionKey[0] });
  queryClient.setQueryData(sessionKey, session);
}

/** A new session starts without a selected workspace. */
export function useChangeUser() {
  const queryClient = useQueryClient();
  return (user: User | null) => setSession(queryClient, user && { user, activeTenantId: null });
}

/** For requests that end with somebody signed in. */
export function useSignInRequest<Input extends object>(path: string) {
  const changeUser = useChangeUser();
  return useMutation({
    mutationFn: (input: Input) => api.post<{ user: User }>(path, input),
    onSuccess: ({ user }) => changeUser(user),
  });
}

export function useSignOut() {
  const changeUser = useChangeUser();
  return useMutation({
    mutationFn: async () => {
      await saveUnsavedDrafts();
      return api.post<null>('/auth/sign-out');
    },
    onSuccess: () => changeUser(null),
  });
}
