import { useCallback, useEffect, useReducer, useRef, useState } from 'react'

import {
  canLoadMore,
  cursorPaginationReducer,
  hasMorePages,
  initialCursorPagination,
} from './cursor-pagination'

export interface CursorPage<T> {
  items: T[]
  nextCursor: string | null
}

/** Loads one page; `cursor` is `undefined` for the first page. */
export type FetchCursorPage<T> = (cursor: string | undefined, signal: AbortSignal) => Promise<CursorPage<T>>

export interface CursorPaginationResult<T> {
  items: T[]
  loading: boolean
  loadingMore: boolean
  error: unknown
  loadMoreError: unknown
  /** Feed to `DataTable.hasMore`; false after a failed page so the table does not retry it in a loop. */
  hasMore: boolean
  /** Requests the next page; also the retry after a failed one. */
  loadMore: () => void
  /** Drops every page and loads the first one again. */
  reload: () => void
}

const isAbort = (error: unknown) => error instanceof DOMException && error.name === 'AbortError'

/**
 * HOOK: a cursor-paginated list. A new `fetchPage` identity (new query) restarts from the first
 * page, so memoise it on exactly the inputs of the query. `onPage` sees every page as it lands.
 */
export function useCursorPagination<T>(
  fetchPage: FetchCursorPage<T>,
  onPage?: (items: T[]) => void,
): CursorPaginationResult<T> {
  const [state, dispatch] = useReducer(cursorPaginationReducer<T>, undefined, initialCursorPagination<T>)
  const [version, setVersion] = useState(0)
  const generation = useRef(0)
  const controller = useRef<AbortController | null>(null)
  // Guards two requests within one render, before `loadingMore` reaches the closure.
  const inFlight = useRef(false)
  const onPageRef = useRef(onPage)

  useEffect(() => {
    onPageRef.current = onPage
  })

  const request = useCallback(
    (requestGeneration: number, cursor: string | undefined, signal: AbortSignal) => {
      const append = cursor !== undefined
      inFlight.current = true
      fetchPage(cursor, signal)
        .then((page) => {
          if (requestGeneration !== generation.current) return
          inFlight.current = false
          onPageRef.current?.(page.items)
          dispatch({ type: 'pageLoaded', generation: requestGeneration, append, items: page.items, nextCursor: page.nextCursor })
        })
        .catch((error: unknown) => {
          if (requestGeneration !== generation.current || isAbort(error)) return
          inFlight.current = false
          dispatch({ type: 'pageFailed', generation: requestGeneration, append, error })
        })
    },
    [fetchPage],
  )

  useEffect(() => {
    const current = ++generation.current
    const next = new AbortController()
    controller.current = next
    dispatch({ type: 'reset', generation: current })
    request(current, undefined, next.signal)
    return () => next.abort()
  }, [request, version])

  const loadMore = useCallback(() => {
    if (inFlight.current || !canLoadMore(state) || !controller.current) return
    dispatch({ type: 'loadMoreStarted', generation: generation.current })
    request(generation.current, state.nextCursor ?? undefined, controller.current.signal)
  }, [request, state])

  const reload = useCallback(() => setVersion((current) => current + 1), [])

  return {
    items: state.items,
    loading: state.loading,
    loadingMore: state.loadingMore,
    error: state.error,
    loadMoreError: state.loadMoreError,
    hasMore: hasMorePages(state),
    loadMore,
    reload,
  }
}
