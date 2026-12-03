/**
 * State of a cursor-paginated list loaded page by page (infinite scroll).
 * Every fresh load (first mount, reload, new query) opens a new `generation`;
 * results of an older generation arrive late and are dropped.
 */
export interface CursorPaginationState<T> {
  generation: number
  items: T[]
  nextCursor: string | null
  /** The first page is loading. */
  loading: boolean
  /** A next page is loading. */
  loadingMore: boolean
  /** The first page failed; nothing to show. */
  error: unknown
  /** A next page failed; the rows already loaded stay. */
  loadMoreError: unknown
}

export type CursorPaginationAction<T> =
  | { type: 'reset'; generation: number }
  | { type: 'loadMoreStarted'; generation: number }
  | { type: 'pageLoaded'; generation: number; append: boolean; items: T[]; nextCursor: string | null }
  | { type: 'pageFailed'; generation: number; append: boolean; error: unknown }

export function initialCursorPagination<T>(): CursorPaginationState<T> {
  return { generation: 0, items: [], nextCursor: null, loading: true, loadingMore: false, error: null, loadMoreError: null }
}

/** A next page can be requested: the first page is in, a cursor remains and nothing is in flight. */
export function canLoadMore<T>(state: CursorPaginationState<T>): boolean {
  return !state.loading && !state.loadingMore && state.nextCursor !== null
}

/**
 * Whether the table may ask for the next page by itself. Off after a failed page: the table
 * re-checks after every render, so leaving it on would retry the failure in a loop.
 */
export function hasMorePages<T>(state: CursorPaginationState<T>): boolean {
  return state.nextCursor !== null && state.loadMoreError === null
}

export function cursorPaginationReducer<T>(
  state: CursorPaginationState<T>,
  action: CursorPaginationAction<T>,
): CursorPaginationState<T> {
  if (action.type === 'reset') return { ...initialCursorPagination<T>(), generation: action.generation }
  if (action.generation !== state.generation) return state

  switch (action.type) {
    case 'loadMoreStarted':
      return canLoadMore(state) ? { ...state, loadingMore: true, loadMoreError: null } : state
    case 'pageLoaded':
      return {
        ...state,
        items: action.append ? [...state.items, ...action.items] : action.items,
        nextCursor: action.nextCursor,
        loading: false,
        loadingMore: false,
      }
    case 'pageFailed':
      return action.append
        ? { ...state, loadingMore: false, loadMoreError: action.error }
        : { ...state, loading: false, error: action.error }
  }
}
