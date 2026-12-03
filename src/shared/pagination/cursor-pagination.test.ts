import { describe, expect, it } from 'vitest'

import {
  canLoadMore,
  cursorPaginationReducer as reduce,
  hasMorePages,
  initialCursorPagination,
  type CursorPaginationState,
} from './cursor-pagination'

const firstPageIn = (): CursorPaginationState<string> =>
  reduce(reduce(initialCursorPagination<string>(), { type: 'reset', generation: 1 }), {
    type: 'pageLoaded',
    generation: 1,
    append: false,
    items: ['a', 'b'],
    nextCursor: '2',
  })

describe('cursor pagination', () => {
  it('appends the next page after the rows already loaded', () => {
    const loading = reduce(firstPageIn(), { type: 'loadMoreStarted', generation: 1 })
    expect(loading.loadingMore).toBe(true)
    const next = reduce(loading, { type: 'pageLoaded', generation: 1, append: true, items: ['c'], nextCursor: null })
    expect(next.items).toEqual(['a', 'b', 'c'])
    expect(hasMorePages(next)).toBe(false)
  })

  it('drops a page that arrives after a reset', () => {
    const reset = reduce(firstPageIn(), { type: 'reset', generation: 2 })
    const stale = reduce(reset, { type: 'pageLoaded', generation: 1, append: true, items: ['old'], nextCursor: '3' })
    expect(stale).toBe(reset)
    expect(stale.items).toEqual([])
    expect(stale.loading).toBe(true)
  })

  it('refuses a second next-page request while one is in flight or none is left', () => {
    const loading = reduce(firstPageIn(), { type: 'loadMoreStarted', generation: 1 })
    expect(canLoadMore(loading)).toBe(false)
    const last = reduce(firstPageIn(), { type: 'pageLoaded', generation: 1, append: false, items: ['a'], nextCursor: null })
    expect(reduce(last, { type: 'loadMoreStarted', generation: 1 })).toBe(last)
  })

  it('keeps loaded rows when a next page fails and stops asking until retried', () => {
    const loading = reduce(firstPageIn(), { type: 'loadMoreStarted', generation: 1 })
    const failed = reduce(loading, { type: 'pageFailed', generation: 1, append: true, error: 'boom' })
    expect(failed.items).toEqual(['a', 'b'])
    expect(failed.error).toBeNull()
    // The table must not re-trigger the failed page on its own.
    expect(hasMorePages(failed)).toBe(false)

    const retried = reduce(failed, { type: 'loadMoreStarted', generation: 1 })
    expect(retried.loadingMore).toBe(true)
    expect(retried.loadMoreError).toBeNull()
  })

  it('reports a failed first page as the list error', () => {
    const reset = reduce(initialCursorPagination<string>(), { type: 'reset', generation: 1 })
    const failed = reduce(reset, { type: 'pageFailed', generation: 1, append: false, error: 'boom' })
    expect(failed).toMatchObject({ loading: false, error: 'boom', loadMoreError: null })
  })
})
