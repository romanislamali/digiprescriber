import { useMutation, useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import type { Patient } from '../patients/patients';

export const MEDICINE_FIELDS = [
  'name',
  'form',
  'strength',
  'genericName',
  'frequency',
  'duration',
  'instructions',
  'dosage',
  'route',
  'quantity',
  'notes',
] as const;
export type MedicineField = (typeof MEDICINE_FIELDS)[number];
export type Medicine = Record<MedicineField, string> & {
  /** The product picked from the catalogue, while the text still describes it. */
  catalogueId: string | null;
};

/** In the order they are printed: the left column first, then the right one. */
export const LEFT_SECTIONS = [
  'chiefComplaints',
  'history',
  'examination',
  'diagnosis',
  'investigations',
] as const;
export const RIGHT_SECTIONS = ['advice', 'followUp'] as const;
export type TextSection = (typeof LEFT_SECTIONS)[number] | (typeof RIGHT_SECTIONS)[number];

export type DraftContent = Record<TextSection, string> & { medicines: Medicine[] };

export interface Draft {
  id: string;
  version: number;
  startedAt: string;
  patient: Patient;
  content: DraftContent;
}
export interface DraftListEntry {
  id: string;
  startedAt: string;
  updatedAt: string;
  diagnosis: string;
}

export const fetchDraft = async (id: string) =>
  (await api.get<{ prescription: Draft }>(`/prescriptions/${id}`)).prescription;

/**
 * Always loads a fresh copy: an old one from memory would carry an old version, and the first save
 * would be refused.
 */
export function useDraft(id: string, enabled: boolean) {
  return useQuery({
    queryKey: ['prescriptions', 'one', id],
    queryFn: () => fetchDraft(id),
    enabled,
    gcTime: 0,
    staleTime: Infinity,
    refetchOnReconnect: false,
  });
}

export function usePatientDrafts(patientId: string) {
  return useQuery({
    queryKey: ['prescriptions', 'patient', patientId],
    queryFn: async () =>
      (await api.get<{ prescriptions: DraftListEntry[] }>(`/patients/${patientId}/prescriptions`))
        .prescriptions,
    // Loaded whenever the page opens, but not on every return to the window: each load is recorded.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

export function useStartDraft() {
  return useMutation({
    mutationFn: (patientId: string) =>
      api.post<{ prescriptionId: string }>('/consultations', { patientId }),
  });
}
