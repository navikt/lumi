import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "~/hooks/useSearchParams";
import { fetchFilterBootstrapServerFn } from "~/server/actions";
import type { FilterBootstrapResponse } from "~/types/schemas";
import { shouldRetryQuery } from "~/utils/queryRetry";

export const FILTER_BOOTSTRAP_CACHE_TTL_MS = 5 * 60 * 1000;
const MIN_REFETCH_INTERVAL_MS = 60 * 1000;

export const filterBootstrapQueryKey = (team?: string) =>
  ["filterBootstrap", { team }] as const;

export function getFilterBootstrapRefetchInterval(
  generatedAt: string | undefined,
  dataUpdatedAt: number,
) {
  const generatedAtMs = generatedAt ? Date.parse(generatedAt) : Number.NaN;
  if (!Number.isFinite(generatedAtMs) || dataUpdatedAt <= 0) {
    return FILTER_BOOTSTRAP_CACHE_TTL_MS;
  }

  const apparentCacheAge = dataUpdatedAt - generatedAtMs;
  if (apparentCacheAge <= 0) {
    return FILTER_BOOTSTRAP_CACHE_TTL_MS;
  }
  if (apparentCacheAge >= FILTER_BOOTSTRAP_CACHE_TTL_MS) {
    return MIN_REFETCH_INTERVAL_MS;
  }

  return Math.max(
    FILTER_BOOTSTRAP_CACHE_TTL_MS - apparentCacheAge,
    MIN_REFETCH_INTERVAL_MS,
  );
}

/** Reads the filters the dashboard page keeps up to date. */
export function useCachedFilterBootstrap() {
  const { params } = useSearchParams();

  return useQuery<FilterBootstrapResponse>({
    queryKey: filterBootstrapQueryKey(params.team),
    queryFn: () =>
      fetchFilterBootstrapServerFn({ data: { team: params.team } }),
    enabled: false,
    retry: shouldRetryQuery,
  });
}

/** One active observer per dashboard page shares the filters with all its data views. */
export function useFilterBootstrap() {
  const { params } = useSearchParams();

  return useQuery<FilterBootstrapResponse>({
    queryKey: filterBootstrapQueryKey(params.team),
    queryFn: () =>
      fetchFilterBootstrapServerFn({ data: { team: params.team } }),
    // Writing the default team into the URL changes the key.
    // The previous response already belongs to that team, so keep showing it
    // instead of the filter skeleton while the new key loads.
    placeholderData: (previousData) =>
      previousData && previousData.selectedTeam === params.team
        ? previousData
        : undefined,
    // Kept on the hook, so the bootstrap follows the same retry rule whatever
    // QueryClient renders it.
    retry: shouldRetryQuery,
    staleTime: FILTER_BOOTSTRAP_CACHE_TTL_MS,
    gcTime: 30 * 60 * 1000, // 30 minutes - keep in cache longer
    refetchInterval: (query) =>
      getFilterBootstrapRefetchInterval(
        query.state.data?.generatedAt,
        query.state.dataUpdatedAt,
      ),
    refetchIntervalInBackground: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
}
