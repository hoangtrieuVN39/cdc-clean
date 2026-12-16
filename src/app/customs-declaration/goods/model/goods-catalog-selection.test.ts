import { describe, expect, it } from 'vitest'

import { GoodsCatalogItem } from '@/modules/customs-declaration'

import {
  absorbCatalogItems,
  EMPTY_SELECTION,
  sameIds,
  toggleAll,
  toggleId,
  visibleCatalogItems,
} from './goods-catalog-selection'

function item(id: string, name: string, itemCode: string | null, inDeclaration = false): GoodsCatalogItem {
  return new GoodsCatalogItem({
    id,
    name,
    itemCode,
    hsCode: null,
    originCountryCode: null,
    unit1Code: null,
    unit2Code: null,
    importTariffCode: null,
    vatTariffCode: null,
    inDeclaration,
  })
}

const ITEMS = [item('a', 'Áo thun', 'AT-001'), item('b', 'Quần jean', 'QJ-002', true), item('c', 'Giày', null)]
const ids = (items: GoodsCatalogItem[]) => items.map((entry) => entry.id)
const sorted = (set: ReadonlySet<string>) => [...set].sort()

describe('goods catalog selection', () => {
  it('pre-checks rows already on the declaration as their page loads', () => {
    const first = absorbCatalogItems(EMPTY_SELECTION, ITEMS.slice(0, 2))
    expect(sorted(first.selectedIds)).toEqual(['b'])
    const second = absorbCatalogItems(first, [item('d', 'Mũ', 'ML-005', true)])
    expect(sorted(second.selectedIds)).toEqual(['b', 'd'])
    expect(sameIds(second.selectedIds, second.initialIds)).toBe(true)
  })

  it('never re-checks a row the user unchecked when it loads again', () => {
    const unchecked = toggleId(absorbCatalogItems(EMPTY_SELECTION, ITEMS), 'b')
    // The same row comes back in a later search or a reload.
    const reloaded = absorbCatalogItems(unchecked, [item('b', 'Quần jean', 'QJ-002', true)])
    expect(reloaded.selectedIds.has('b')).toBe(false)
    expect(sameIds(reloaded.selectedIds, reloaded.initialIds)).toBe(false)
  })

  it('removes an automatic selection when the fresh marker turns false but preserves a deliberate selection', () => {
    const loaded = absorbCatalogItems(EMPTY_SELECTION, ITEMS)
    const unmarked = [item('b', 'Quần jean', 'QJ-002', false)]
    const refreshed = absorbCatalogItems(loaded, unmarked)
    expect(refreshed.selectedIds.has('b')).toBe(false)
    expect(refreshed.initialIds.has('b')).toBe(false)
    const deliberate = toggleId(toggleId(loaded, 'b'), 'b')
    const refreshedDeliberate = absorbCatalogItems(deliberate, unmarked)
    expect(refreshedDeliberate.selectedIds.has('b')).toBe(true)
    expect(refreshedDeliberate.initialIds.has('b')).toBe(false)
  })

  it('keeps Platform order on "Tất cả" and follows the live checkboxes on "Chưa chọn"', () => {
    const selection = absorbCatalogItems(EMPTY_SELECTION, ITEMS)
    expect(ids(visibleCatalogItems(ITEMS, selection, 'ALL', ''))).toEqual(['a', 'b', 'c'])
    expect(ids(visibleCatalogItems(ITEMS, toggleId(selection, 'a'), 'UNSELECTED', ''))).toEqual(['c'])
  })

  it('lists every selected row on "Đã chọn", even those outside the current search results', () => {
    const selection = toggleId(absorbCatalogItems(EMPTY_SELECTION, ITEMS), 'a')
    // A search for "giày" loaded only row c.
    const loaded = [ITEMS[2]!]
    expect(ids(visibleCatalogItems(loaded, selection, 'SELECTED', ''))).toEqual(['a', 'b'])
    expect(ids(visibleCatalogItems(loaded, selection, 'SELECTED', ' qj-'))).toEqual(['b'])
  })

  it('toggles one row without touching the original selection', () => {
    const original = toggleId(EMPTY_SELECTION, 'a')
    expect(sorted(toggleId(original, 'b').selectedIds)).toEqual(['a', 'b'])
    expect(sorted(toggleId(original, 'a').selectedIds)).toEqual([])
    expect(sorted(original.selectedIds)).toEqual(['a'])
  })

  it('selects every visible row, then clears them once all are selected', () => {
    const some = toggleAll(toggleId(EMPTY_SELECTION, 'a'), ['a', 'b'])
    expect(sorted(some.selectedIds)).toEqual(['a', 'b'])
    expect(sorted(toggleAll(some, ['a', 'b']).selectedIds)).toEqual([])
    expect(sorted(toggleAll(EMPTY_SELECTION, []).selectedIds)).toEqual([])
  })

  it('compares selections regardless of order', () => {
    expect(sameIds(new Set(['a', 'b']), new Set(['b', 'a']))).toBe(true)
    expect(sameIds(new Set(['a']), new Set(['a', 'b']))).toBe(false)
  })
})
