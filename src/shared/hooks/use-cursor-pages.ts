import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

/** One page of a cursor-paginated list: `nextCursor` is `null` on the last page. */
export interface CursorPage<TItem> {
  items: TItem[]
  nextCursor: string | null
}

export type LoadCursorPage<TItem> = (
  cursor: string | undefined,
  signal: AbortSignal,
  previousPage?: CursorPage<TItem>,
) => Promise<CursorPage<TItem>>

export interface CursorPagesState<TItem> {
  items: TItem[]
  /** The most recent successful list, not a previous list for a different key. */
  pages: readonly CursorPage<TItem>[] | null
  refreshing: boolean
  refreshError: unknown
  /** Nothing to show yet: the first page is loading. */
  loading: boolean
  /** The first page failed and nothing is shown; once rows are shown, a failed reload keeps them. */
  error: unknown
  loadingMore: boolean
  loadMoreError: unknown
  /** False after a failed page, so a list does not retry it in a loop; `loadMore` is the retry. */
  hasMore: boolean
  loadMore: () => void
  /** Reads every loaded page again and swaps them in at once (cheap when the source caches them). */
  reread: () => void
  /** Loads from the first page again, as many pages as are shown, keeping the rows shown until they land. */
  reset: () => void
}

interface PagesState<TItem> {
  key: string
  pages: CursorPage<TItem>[] | null
  listing: boolean
  error: unknown
  loadingMore: boolean
  loadMoreError: unknown
}

const NO_ITEMS: never[] = []

function initialState<TItem>(key: string): PagesState<TItem> {
  return { key, pages: null, listing: true, error: null, loadingMore: false, loadMoreError: null }
}

/** The cursor each loaded page was read with: none for the first, the previous page's `nextCursor` after. */
function cursorsOf<TItem>(pages: readonly CursorPage<TItem>[]): (string | undefined)[] {
  return pages.map((_page, index) => (index === 0 ? undefined : (pages[index - 1].nextCursor ?? undefined)))
}

/** Reads `count` pages one after another from the first (each cursor comes from the page before), stopping early at the last page. */
async function readFromStart<TItem>(load: LoadCursorPage<TItem>, count: number, signal: AbortSignal): Promise<CursorPage<TItem>[]> {
  const pages: CursorPage<TItem>[] = []
  let cursor: string | undefined
  do {
    const page = await load(cursor, signal, pages.at(-1))
    pages.push(page)
    cursor = page.nextCursor ?? undefined
  } while (cursor !== undefined && pages.length < count)
  return pages
}

/**
 * HOOK: a cursor-paginated list, loaded page by page through `loadPage`. A new `key` starts over.
 * A newer load replaces an older one, which is cancelled after the newer one has started, so a request
 * the source shares between callers is not cancelled under the new load.
 */
export function useCursorPages<TItem>(key: string, loadPage: LoadCursorPage<TItem>): CursorPagesState<TItem> {
  const [state, setState] = useState<PagesState<TItem>>(() => initialState(key))
  const loadRef = useRef(loadPage)
  const pagesRef = useRef<CursorPage<TItem>[] | null>(null)
  /** The list load in flight; `fromStart` when it ignores the loaded pages (a reset or a new key). */
  const listRun = useRef<{ controller: AbortController; fromStart: boolean } | null>(null)
  const moreRun = useRef<AbortController | null>(null)

  useEffect(() => {
    loadRef.current = loadPage
  }, [loadPage])

  const loadList = useCallback((read: (signal: AbortSignal) => Promise<CursorPage<TItem>[]>, fromStart: boolean) => {
    const controller = new AbortController()
    const previous = listRun.current
    const run = { controller, fromStart }
    listRun.current = run
    const previousMore = moreRun.current
    moreRun.current = null
    setState((current) => ({ ...current, listing: true, error: null, loadingMore: false, loadMoreError: null }))

    const pending = read(controller.signal)
    previous?.controller.abort()
    previousMore?.abort()
    pending.then(
      (pages) => {
        if (listRun.current !== run) return
        listRun.current = null
        pagesRef.current = pages
        setState((current) => ({ ...current, pages, listing: false }))
      },
      (error: unknown) => {
        if (listRun.current !== run) return
        listRun.current = null
        setState((current) => ({ ...current, listing: false, error }))
      },
    )
  }, [])

  useEffect(() => {
    loadRef.current = loadPage
    pagesRef.current = null
    setState((current) => (current.key === key && current.pages === null ? current : initialState(key)))
    loadList((signal) => readFromStart(loadRef.current, 1, signal), true)
    return () => {
      listRun.current?.controller.abort()
      listRun.current = null
      moreRun.current?.abort()
      moreRun.current = null
    }
    // `loadPage` changes with `key`; reacting to `key` alone keeps a new loader identity from reloading.
  }, [key, loadList])

  const loadMore = useCallback(() => {
    const previousPage = pagesRef.current?.at(-1)
    const cursor = previousPage?.nextCursor
    if (!cursor || moreRun.current || listRun.current) return
    const controller = new AbortController()
    moreRun.current = controller
    setState((current) => ({ ...current, loadingMore: true, loadMoreError: null }))
    loadRef.current(cursor, controller.signal, previousPage).then(
      (page) => {
        if (moreRun.current !== controller) return
        moreRun.current = null
        const pages = [...(pagesRef.current ?? []), page]
        pagesRef.current = pages
        setState((current) => ({ ...current, pages, loadingMore: false }))
      },
      (error: unknown) => {
        if (moreRun.current !== controller) return
        moreRun.current = null
        setState((current) => ({ ...current, loadingMore: false, loadMoreError: error }))
      },
    )
  }, [])

  // A pending reset already brings fresh pages; rereading the old cursors would replace it with stale ones.
  const reread = useCallback(() => {
    if (listRun.current?.fromStart) return
    const pages = pagesRef.current
    loadList((signal) => Promise.all((pages ? cursorsOf(pages) : [undefined]).map((cursor) => loadRef.current(cursor, signal))), pages === null)
  }, [loadList])

  const reset = useCallback(() => {
    const count = pagesRef.current?.length ?? 1
    loadList((signal) => readFromStart(loadRef.current, count, signal), true)
  }, [loadList])

  const current = state.key === key ? state : initialState<TItem>(key)
  const items = useMemo(() => current.pages?.flatMap((page) => page.items) ?? NO_ITEMS, [current.pages])

  return {
    items,
    pages: current.pages,
    refreshing: current.listing,
    refreshError: current.error,
    loading: current.pages === null && current.listing,
    error: current.pages === null ? current.error : null,
    loadingMore: current.loadingMore,
    loadMoreError: current.loadMoreError,
    hasMore: Boolean(current.pages?.at(-1)?.nextCursor) && !current.loadMoreError,
    loadMore,
    reread,
    reset,
  }
}
