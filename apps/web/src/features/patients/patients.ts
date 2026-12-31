import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { api } from '../../lib/api';

export const SEXES = ['FEMALE', 'MALE', 'OTHER', 'UNKNOWN'] as const;
export type Sex = (typeof SEXES)[number];

export interface Patient {
  id: string;
  fullName: string;
  sex: Sex;
  dateOfBirth: string | null;
  dateOfBirthIsEstimated: boolean;
  phone: string | null;
  version: number;
}

export interface PatientInput {
  fullName: string;
  sex: Sex;
  birth: { kind: 'date'; date: string } | { kind: 'age'; years: number; months?: number } | null;
  phone: string | null;
}

/** Every load is recorded as access to patient data, so only load when somebody asks for it. */
const ON_REQUEST = { staleTime: 30_000, refetchOnWindowFocus: false, refetchOnReconnect: false };

const patientsKey = ['patients'];
const patientKey = (id: string) => [...patientsKey, 'one', id];

/** The search text is sent in the body, never in a URL. */
export function usePatientSearch(query: string) {
  return useInfiniteQuery({
    queryKey: [...patientsKey, 'search', query],
    queryFn: ({ pageParam }) =>
      api.post<{ patients: Patient[]; hasMore: boolean }>('/patients/search', {
        query,
        ...(pageParam && { after: pageParam }),
      }),
    initialPageParam: '',
    getNextPageParam: ({ patients, hasMore }) => (hasMore ? patients.at(-1)?.id : undefined),
    placeholderData: keepPreviousData,
    ...ON_REQUEST,
  });
}

export function usePatient(id: string) {
  return useQuery({
    queryKey: patientKey(id),
    queryFn: async () => (await api.get<{ patient: Patient }>(`/patients/${id}`)).patient,
    ...ON_REQUEST,
  });
}

function useSaved() {
  const queryClient = useQueryClient();
  return ({ patient }: { patient: Patient }) => {
    queryClient.setQueryData(patientKey(patient.id), patient);
    return queryClient.invalidateQueries({ queryKey: [...patientsKey, 'search'] });
  };
}

export function useCreatePatient() {
  const onSuccess = useSaved();
  return useMutation({
    mutationFn: (input: PatientInput & { confirmedNotDuplicate: boolean }) =>
      api.post<{ patient: Patient }>('/patients', input),
    onSuccess,
  });
}

export function useUpdatePatient(id: string) {
  const onSuccess = useSaved();
  return useMutation({
    mutationFn: (input: PatientInput & { version: number }) =>
      api.put<{ patient: Patient }>(`/patients/${id}`, input),
    onSuccess,
  });
}
