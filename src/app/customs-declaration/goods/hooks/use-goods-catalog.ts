import {useCallback, useEffect, useMemo, useState} from 'react';

import type {
  GoodsCatalogItem,
  GoodsCatalogService,
} from '@/modules/customs-declaration';
import {
  useCursorPagination,
  type PaginatedList,
} from '@/shared/hooks/use-cursor-pagination';
import {useDebouncedValue} from '@/shared/hooks/use-debounced-value';
import {
  EMPTY_SELECTION,
  toggleAll as toggleAllItems,
  toggleItem,
  visibleCatalogItems,
  type GoodsCatalogFilter,
  type GoodsCatalogSelection,
  type GoodsCatalogTab,
} from '../model/goods-catalog-selection';

const SEARCH_DEBOUNCE_MS = 300;

interface GoodsCatalogState {
  /** Rows of the active tab. */
  list: PaginatedList<GoodsCatalogItem>;
  filter: GoodsCatalogFilter;
  selection: GoodsCatalogSelection;
}

/** Owns catalogue search, pagination and selection across three tabs. */
export function useGoodsCatalog(
  goodsCatalogService: Pick<
    GoodsCatalogService,
    'listCatalog' | 'refresh' | 'subscribe'
  >,
  shipmentId: string,
): GoodsCatalogState {
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<GoodsCatalogTab>('ALL');
  // Rows picked by the user, kept across pages, searches and tabs.
  const [selectedItems, setSelectedItems] = useState(EMPTY_SELECTION);

  // Wait 300 ms after typing stops before searching.
  const debouncedSearch = useDebouncedValue(search, SEARCH_DEBOUNCE_MS);
  const query = debouncedSearch.trim();

  // Load catalogue pages for the normalized search query.
  const catalogPagination = useCursorPagination(
    query,
    (cursor, signal) =>
      goodsCatalogService.listCatalog(shipmentId, {q: query, cursor}, signal),
    item => item.id,
  );

  const {reset} = catalogPagination;

  useEffect(
    () =>
      goodsCatalogService.subscribe(shipmentId, event => {
        if (event.type === 'CATALOG_INVALIDATED') {
          reset();
        }
      }),
    [reset, goodsCatalogService, shipmentId],
  );

  const reload = useCallback(
    () => goodsCatalogService.refresh(shipmentId),
    [goodsCatalogService, shipmentId],
  );

  /** Toggles one catalogue item. */
  const toggleSelected = useCallback((item: GoodsCatalogItem) => {
    setSelectedItems(currentItems => toggleItem(currentItems, item));
  }, []);

  /** Toggles all rows currently visible in the table. */
  const toggleAll = useCallback((items: GoodsCatalogItem[]) => {
    setSelectedItems(currentItems => toggleAllItems(currentItems, items));
  }, []);

  // Stable until the selection changes, so the table keeps its columns while the user types.
  const selection = useMemo(
    () => ({selectedItems, toggleSelected, toggleAll}),
    [selectedItems, toggleSelected, toggleAll],
  );

  // The selected tab lists every picked row, independently of the current API page.
  const visibleItems = useMemo(
    () =>
      visibleCatalogItems(
        selectedItems,
        catalogPagination.items,
        activeTab,
        debouncedSearch,
      ),
    [catalogPagination.items, selectedItems, activeTab, debouncedSearch],
  );

  // The selected tab is local-only and does not load or paginate the API result.
  const isSelectedTab = activeTab === 'SELECTED';

  return {
    list: {
      items: visibleItems,
      loading: !isSelectedTab && catalogPagination.loading,
      loadingMore: !isSelectedTab && catalogPagination.loadingMore,
      error: isSelectedTab ? null : catalogPagination.error,
      loadMoreError: isSelectedTab ? null : catalogPagination.loadMoreError,
      hasMore: !isSelectedTab && catalogPagination.hasMore,
      loadMore: catalogPagination.loadMore,
      reload,
    },
    filter: {search, setSearch, activeTab, setActiveTab},
    selection,
  };
}
