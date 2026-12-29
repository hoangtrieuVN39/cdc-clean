import type {GoodsCatalogItem} from '@/modules/customs-declaration';

/** Catalogue import tabs. */
export type GoodsCatalogTab = 'ALL' | 'SELECTED' | 'UNSELECTED';

export const GOODS_CATALOG_TABS: GoodsCatalogTab[] = [
  'ALL',
  'SELECTED',
  'UNSELECTED',
];

/** Rows picked by the user, by ID. Whole items are kept so the selected tab can show rows no longer loaded. */
type SelectedCatalogItems = ReadonlyMap<string, GoodsCatalogItem>;

/** Search text and tab that decide which catalogue rows are shown. */
export interface GoodsCatalogFilter {
  search: string;
  setSearch: (value: string) => void;
  activeTab: GoodsCatalogTab;
  setActiveTab: (tab: GoodsCatalogTab) => void;
}

/** Picked rows and how to change them. */
export interface GoodsCatalogSelection {
  selectedItems: SelectedCatalogItems;
  toggleSelected: (item: GoodsCatalogItem) => void;
  toggleAll: (items: GoodsCatalogItem[]) => void;
}

export const EMPTY_SELECTION: SelectedCatalogItems = new Map();

/** Returns items visible in the active tab. */
export function visibleCatalogItems(
  selectedItems: SelectedCatalogItems,
  loadedItems: GoodsCatalogItem[],
  tab: GoodsCatalogTab,
  search: string,
): GoodsCatalogItem[] {
  if (tab === 'ALL') {
    return loadedItems;
  }

  if (tab === 'UNSELECTED') {
    return loadedItems.filter(item => !selectedItems.has(item.id));
  }

  return [...selectedItems.values()].filter(item => item.matches(search));
}

/** Selects one item, or clears it when it is already selected. */
export function toggleItem(
  selectedItems: SelectedCatalogItems,
  item: GoodsCatalogItem,
): SelectedCatalogItems {
  return toggleAll(selectedItems, [item]);
}

/** Selects all given items, or clears them when all are already selected. */
export function toggleAll(
  selectedItems: SelectedCatalogItems,
  items: GoodsCatalogItem[],
): SelectedCatalogItems {
  const areAllSelected = items.every(item => selectedItems.has(item.id));
  const nextItems = new Map(selectedItems);

  for (const item of items) {
    if (areAllSelected) {
      nextItems.delete(item.id);
    } else {
      nextItems.set(item.id, item);
    }
  }

  return nextItems;
}
