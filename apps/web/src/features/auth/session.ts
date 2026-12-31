import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../lib/api';

export interface User {
  id: string;
  email: string;
}

const sessionKey = ['session'];

/** `null` means nobody is signed in. The session itself is in a cookie that scripts cannot read. */
export function useSession() {
  return useQuery({
    queryKey: sessionKey,
    queryFn: async (): Promise<User | null> => {
      try {
        return (await api.get<{ user: User }>('/auth/session')).user;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 60_000,
  });
}

/** Drops everything loaded for the previous user. The session entry stays: open pages watch it. */
function changeUser(queryClient: QueryClient, user: User | null): void {
  queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== sessionKey[0] });
  queryClient.setQueryData(sessionKey, user);
}

/** For requests that end with somebody signed in. */
export function useSignInRequest<Input extends object>(path: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Input) => api.post<{ user: User }>(path, input),
    onSuccess: ({ user }) => {
      changeUser(queryClient, user);
    },
  });
}

export function useSignOut() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<null>('/auth/sign-out'),
    onSuccess: () => {
      changeUser(queryClient, null);
    },
  });
}
