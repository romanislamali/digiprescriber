import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';

export interface CatalogueEntry {
  id: string;
  name: string;
  genericName: string;
  strength: string;
  form: string;
  company: string;
}
interface SearchResult {
  medicines: CatalogueEntry[];
  hasMore: boolean;
  list: { credit: string; fetchedAt: string; reviewed: boolean } | null;
}

export function useMedicineSearch(query: string, enabled: boolean) {
  return useQuery({
    queryKey: ['medicines', query],
    queryFn: () => api.post<SearchResult>('/medicines/search', { query }),
    enabled,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
}
