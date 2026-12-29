import {describe, expect, it} from 'vitest';

import {GoodsCatalogItem} from '@/modules/customs-declaration';

import {
  EMPTY_SELECTION,
  toggleAll,
  toggleItem,
  visibleCatalogItems,
} from './goods-catalog-selection';

function item(
  id: string,
  name: string,
  itemCode: string | null,
): GoodsCatalogItem {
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
    inDeclaration: false,
  });
}

const A = item('a', 'Áo thun', 'AT-001');
const B = item('b', 'Quần jean', 'QJ-002');
const C = item('c', 'Giày', null);
const ids = (items: GoodsCatalogItem[]) => items.map(entry => entry.id);

describe('goods catalog selection', () => {
  it('keeps Platform order on "Tất cả" and follows the live checkboxes on "Chưa chọn"', () => {
    const selection = toggleItem(EMPTY_SELECTION, A);

    expect(ids(visibleCatalogItems(selection, [A, B, C], 'ALL', ''))).toEqual([
      'a',
      'b',
      'c',
    ]);

    expect(
      ids(visibleCatalogItems(selection, [A, B, C], 'UNSELECTED', '')),
    ).toEqual(['b', 'c']);
  });

  it('lists every selected row on "Đã chọn", even those outside the current search results', () => {
    const selection = toggleItem(toggleItem(EMPTY_SELECTION, A), B);

    expect(ids(visibleCatalogItems(selection, [C], 'SELECTED', ''))).toEqual([
      'a',
      'b',
    ]);

    expect(
      ids(visibleCatalogItems(selection, [C], 'SELECTED', ' qj-')),
    ).toEqual(['b']);
  });

  it('toggles one row without touching the original selection', () => {
    const original = toggleItem(EMPTY_SELECTION, A);

    expect([...toggleItem(original, B).keys()]).toEqual(['a', 'b']);
    expect([...toggleItem(original, A).keys()]).toEqual([]);
    expect([...original.keys()]).toEqual(['a']);
  });

  it('selects every visible row, then clears them once all are selected', () => {
    const all = toggleAll(toggleItem(EMPTY_SELECTION, A), [A, B]);

    expect([...all.keys()]).toEqual(['a', 'b']);
    expect(toggleAll(all, [A, B]).size).toBe(0);
    expect(toggleAll(EMPTY_SELECTION, []).size).toBe(0);
  });
});
