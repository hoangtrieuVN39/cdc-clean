import type { GoodsCatalogItem } from '@/modules/customs-declaration'

/** "Tất cả" / "Đã chọn" / "Chưa chọn" in the import dialog. */
export type GoodsCatalogTab = 'ALL' | 'SELECTED' | 'UNSELECTED'

export const GOODS_CATALOG_TABS: GoodsCatalogTab[] = ['ALL', 'SELECTED', 'UNSELECTED']

/**
 * The checkbox state of the import dialog. The catalogue arrives page by page and per search,
 * so the selection outlives any one list of rows.
 */
export interface GoodsCatalogSelection {
  /** Every catalogue row seen so far, in first-seen order; "Đã chọn" lists from here. */
  known: ReadonlyMap<string, GoodsCatalogItem>
  /** Rows already on the declaration, pre-checked as they load; the baseline for unsaved changes. */
  initialIds: ReadonlySet<string>
  selectedIds: ReadonlySet<string>
  /** Rows the user toggled; a later page never re-checks them. */
  touchedIds: ReadonlySet<string>
}

export const EMPTY_SELECTION: GoodsCatalogSelection = {
  known: new Map(),
  initialIds: new Set(),
  selectedIds: new Set(),
  touchedIds: new Set(),
}

/** Takes in a freshly loaded page: remembers its rows and pre-checks those already on the declaration. */
export function absorbCatalogItems(selection: GoodsCatalogSelection, items: GoodsCatalogItem[]): GoodsCatalogSelection {
  const known = new Map(selection.known)
  const initialIds = new Set(selection.initialIds)
  const selectedIds = new Set(selection.selectedIds)
  for (const item of items) {
    known.set(item.id, item)
    if (item.inDeclaration) {
      initialIds.add(item.id)
      if (!selection.touchedIds.has(item.id)) selectedIds.add(item.id)
    } else {
      initialIds.delete(item.id)
      if (!selection.touchedIds.has(item.id)) selectedIds.delete(item.id)
    }
  }
  return { ...selection, known, initialIds, selectedIds }
}

/**
 * Rows shown for a tab. "Tất cả"/"Chưa chọn" come from the loaded pages of the current search
 * (already filtered by Platform). "Đã chọn" lists every selected row seen, matched locally, so it
 * stays complete whatever the current search loaded.
 */
export function visibleCatalogItems(
  loaded: GoodsCatalogItem[],
  selection: GoodsCatalogSelection,
  tab: GoodsCatalogTab,
  search: string,
): GoodsCatalogItem[] {
  if (tab === 'ALL') return loaded
  if (tab === 'UNSELECTED') return loaded.filter((item) => !selection.selectedIds.has(item.id))
  return [...selection.known.values()].filter((item) => selection.selectedIds.has(item.id) && item.matches(search))
}

export function toggleId(selection: GoodsCatalogSelection, id: string): GoodsCatalogSelection {
  const selectedIds = new Set(selection.selectedIds)
  if (selectedIds.has(id)) selectedIds.delete(id)
  else selectedIds.add(id)
  return { ...selection, selectedIds, touchedIds: new Set(selection.touchedIds).add(id) }
}

/** Header checkbox: selects every visible (loaded) row unless all are selected already, then clears them. */
export function toggleAll(selection: GoodsCatalogSelection, visibleIds: string[]): GoodsCatalogSelection {
  const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selection.selectedIds.has(id))
  const selectedIds = new Set(selection.selectedIds)
  const touchedIds = new Set(selection.touchedIds)
  for (const id of visibleIds) {
    if (allSelected) selectedIds.delete(id)
    else selectedIds.add(id)
    touchedIds.add(id)
  }
  return { ...selection, selectedIds, touchedIds }
}

export function sameIds(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((id) => b.has(id))
}
