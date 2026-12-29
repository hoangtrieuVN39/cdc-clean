import { useCallback, useEffect, useRef, useState } from 'react';

/** One page returned by a cursor-paginated API. */
export interface Page<TItem> {
  items: TItem[];
  /** Cursor for the next page, or `null` when the result is complete. */
  nextCursor: string | null;
}

/** Loads one page for a cursor and supports cancellation through `AbortSignal`. */
type FetchCursorPage<TItem> = (
  cursor: string | undefined,
  signal: AbortSignal,
) => Promise<Page<TItem>>;

export interface Pagination<TItem> {
  items: TItem[];
  loading: boolean;
  loadingMore: boolean;
  error: unknown;
  loadMoreError: unknown;
  hasMore: boolean;
  loadMore: () => void;
  reset: () => void;
  setItems: (updater: (prev: TItem[]) => TItem[]) => void;
}

/** What a table needs to show a cursor-paginated list. */
export type PaginatedList<TItem> = Omit<
  Pagination<TItem>,
  'reset' | 'setItems'
> & {
  reload: () => void;
};

interface PaginationState<TItem> {
  items: TItem[];
  nextCursor: string | null;
  loading: boolean;
  loadingMore: boolean;
  error: unknown;
  loadMoreError: unknown;
}

const INITIAL_STATE: PaginationState<never> = {
  items: [],
  nextCursor: null,
  loading: true,
  loadingMore: false,
  error: null,
  loadMoreError: null,
};

/** Appends `incomingItems` to `existingItems` and removes duplicate IDs when `getId` is provided. */
function appendUnique<TItem>(
  existingItems: TItem[],
  incomingItems: TItem[],
  getId?: (item: TItem) => string | number,
): TItem[] {
  if (incomingItems.length === 0) {
    return existingItems;
  }

  if (!getId) {
    return [...existingItems, ...incomingItems];
  }

  const seenIds = new Set(existingItems.map(getId));
  const uniqueItems = incomingItems.filter(item => !seenIds.has(getId(item)));

  return uniqueItems.length > 0
    ? [...existingItems, ...uniqueItems]
    : existingItems;
}

/**
 * Shared cursor-pagination hook.
 * Reloads from the first page when `resetKey` changes and cancels obsolete requests on replacement or unmount.
 */
export function useCursorPagination<TItem>(
  resetKey: string,
  fetchPage: FetchCursorPage<TItem>,
  getId?: (item: TItem) => string | number,
): Pagination<TItem> {
  // Keep pagination state together so each transition produces one render.
  const [state, setState] = useState<PaginationState<TItem>>(INITIAL_STATE);

  // Track the active request to cancel it and prevent duplicate `loadMore` calls.
  const abortControllerRef = useRef<AbortController | null>(null);

  // Keep the latest callbacks without restarting the lifecycle effect on every render.
  const fetchPageRef = useRef(fetchPage);
  const getIdRef = useRef(getId);

  // Keep callback refs current so `loadPage` uses the latest functions.
  useEffect(() => {
    fetchPageRef.current = fetchPage;
    getIdRef.current = getId;
  });

  // Reload from the first page when `resetKey` changes and cancel active work during cleanup.
  useEffect(() => {
    void loadPage();

    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, [resetKey]);

  /** Loads the first page when no cursor is supplied and appends when a cursor is supplied. */
  async function loadPage(cursor?: string) {

    // Cancel the previous request so an old result cannot overwrite newer data.
    abortControllerRef.current?.abort();

    const controller = new AbortController();
    abortControllerRef.current = controller;

    const isLoadMore = cursor !== undefined;

    // Preserve rows while loading more and reset the state for a new first-page load.
    setState(currentState =>
      isLoadMore
        ? { ...currentState, loadingMore: true, loadMoreError: null }
        : { ...INITIAL_STATE },
    );

    try {
      const page = await fetchPageRef.current(cursor, controller.signal);

      // Ignore a result when this request was cancelled while waiting.
      if (controller.signal.aborted) {
        return;
      }

      setState(currentState => ({
        items: isLoadMore
          ? appendUnique(currentState.items, page.items, getIdRef.current)
          : page.items,
        nextCursor: page.nextCursor,
        loading: false,
        loadingMore: false,
        error: null,
        loadMoreError: null,
      }));
    } catch (error) {

      // An intentional cancellation is not reported as a request error.
      if (controller.signal.aborted) {
        return;
      }

      setState(currentState =>
        isLoadMore
          ? { ...currentState, loadingMore: false, loadMoreError: error }
          : { ...currentState, loading: false, error },
      );
    } finally {

      // Clear the controller only when this is still the active request.
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  }

  /** Loads the next page unless the list is complete or another request is active. */
  const loadMore = useCallback(() => {
    if (
      !state.nextCursor ||
      state.loading ||
      state.loadingMore ||
      abortControllerRef.current
    ) {
      return;
    }

    void loadPage(state.nextCursor);
  }, [state.nextCursor, state.loading, state.loadingMore]);

  /** Reloads the complete list from the first page. */
  const reset = useCallback(() => {
    void loadPage();
  }, []);

  /** Lets a feature hook patch visible items without refetching the list. */
  const setItems = useCallback(
    (updater: (currentItems: TItem[]) => TItem[]) => {
      setState(currentState => ({
        ...currentState,
        items: updater(currentState.items),
      }));
    },
    [],
  );

  return {
    items: state.items,
    loading: state.loading,
    loadingMore: state.loadingMore,
    error: state.error,
    loadMoreError: state.loadMoreError,
    hasMore: Boolean(state.nextCursor),
    loadMore,
    reset,
    setItems,
  };
}
