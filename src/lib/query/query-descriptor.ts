/**
 * How to read and cache one piece of server state. The shape matches the query options of the app's
 * cache library, so the UI hands it straight to its query hook, while application code that declares
 * it stays free of that library. Types only: any layer may import them.
 */
export interface QueryDescriptor<T> {
  queryKey: readonly unknown[]
  queryFn: (context: { signal: AbortSignal }) => Promise<T>
  staleTime?: number
  gcTime?: number
}

/** A list read page by page: `getNextPageParam` returns `undefined` on the last page. */
export interface InfiniteQueryDescriptor<TPage, TPageParam> {
  queryKey: readonly unknown[]
  queryFn: (context: { signal: AbortSignal; pageParam: TPageParam }) => Promise<TPage>
  initialPageParam: TPageParam
  getNextPageParam: (lastPage: TPage) => TPageParam | undefined
  staleTime?: number
  gcTime?: number
}

/** A page of a cursor-paginated endpoint: `nextCursor` is `null` on the last page. */
export interface CursorPage {
  nextCursor: string | null
}

/** A cursor-paginated list; the first page has no cursor. */
export type CursorQueryDescriptor<TPage extends CursorPage> = InfiniteQueryDescriptor<TPage, string | undefined>
