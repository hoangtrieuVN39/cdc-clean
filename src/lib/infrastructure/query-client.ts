import { QueryClient, type InfiniteData, type QueryKey } from '@tanstack/query-core'

import type { CursorPage, CursorQueryDescriptor } from '@/lib/query'

/** Cache types module infrastructure may use without depending on the library itself. */
export type { InfiniteData, QueryClient, QueryKey } from '@tanstack/query-core'

/** A cached read is served without refetching for this long. */
const DEFAULT_STALE_TIME_MS = 60_000

/**
 * The app's server-state cache. Framework-free (`query-core`), so repositories can keep it in step
 * with their writes; React only subscribes to it through `QueryClientProvider`.
 * Reads are not retried here: the Platform client already retries transient failures.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: DEFAULT_STALE_TIME_MS,
        retry: false,
        refetchOnWindowFocus: false,
      },
    },
  })
}

/**
 * Applies a write's result to the cache so that no read which left the server before the write can
 * replace it: cancels the reads in flight under `scope`, runs `apply`, then fetches the cancelled
 * reads again.
 */
export async function updateAfterWrite(client: QueryClient, scope: QueryKey, apply: () => void): Promise<void> {
  const filters = { queryKey: scope, fetchStatus: 'fetching' as const }
  const cancelled = client.getQueryCache().findAll(filters).map((query) => query.queryKey)
  await client.cancelQueries(filters)
  apply()
  for (const queryKey of cancelled) void client.invalidateQueries({ queryKey, exact: true })
}

/** The paging half of a cursor-paginated query: start without a cursor, stop when `nextCursor` is null. */
export function cursorPaging<TPage extends CursorPage>(): Pick<CursorQueryDescriptor<TPage>, 'initialPageParam' | 'getNextPageParam'> {
  return { initialPageParam: undefined, getNextPageParam: (page) => page.nextCursor ?? undefined }
}

/** Maps every loaded page of a paged query; an unloaded query stays unloaded. */
export function mapInfinitePages<TPage, TPageParam>(
  data: InfiniteData<TPage, TPageParam> | undefined,
  map: (page: TPage) => TPage,
): InfiniteData<TPage, TPageParam> | undefined {
  return data && { ...data, pages: data.pages.map(map) }
}
