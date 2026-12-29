'use client';

import {Checkbox, TableCellText, type DataTableColumn} from '@logiup/ui';

import type {GoodsCatalogItem} from '@/modules/customs-declaration';
import {COLOR, EM_DASH} from '@/shared/ui/design-tokens';
import {formatCountry} from '@/shared/utils/format-country';
import type {Translate} from '@/app/customs-declaration/i18n/i18n';
import type {
  GoodsCatalogSelection,
  GoodsCatalogTab,
} from '../../model/goods-catalog-selection';

const CHECKBOX_CLASS =
  'size-[18px] cursor-pointer rounded-[2px] border-[#A1A1AA] bg-background data-checked:border-primary data-checked:bg-primary';

// White when checked so it stays visible on the green header bar.
const HEADER_CHECKBOX_CLASS =
  'size-[18px] cursor-pointer rounded-[2px] border-[#A1A1AA] bg-white data-checked:border-white data-checked:bg-white data-checked:text-primary';

interface CatalogColumnsOptions {
  t: Translate;
  activeTab: GoodsCatalogTab;
  visibleItems: GoodsCatalogItem[];
  selection: GoodsCatalogSelection;
}

function textColumn(
  key: string,
  header: string,
  width: string,
  getText: (item: GoodsCatalogItem) => string | null,
): DataTableColumn<GoodsCatalogItem> {
  return {
    key,
    header,
    width,
    render: item => <TableCellText text={getText(item) ?? EM_DASH} fullWrap />,
  };
}

/**
 * Only the all-items view keeps checkboxes. Selected and unselected views already have one state,
 * so they show the row number instead.
 */
function selectColumn({
  t,
  activeTab,
  visibleItems,
  selection: {selectedItems, toggleSelected, toggleAll},
}: CatalogColumnsOptions) {
  const allSelected =
    visibleItems.length > 0 &&
    visibleItems.every(item => selectedItems.has(item.id));

  const rowNumberById = new Map(
    visibleItems.map((item, index) => [item.id, index + 1]),
  );

  const column: DataTableColumn<GoodsCatalogItem> = {
    key: 'select',
    width: '4%',
    className: 'pr-2!',
    headerClassName: 'pr-2!',
    header:
      activeTab === 'ALL' ? (
        <div className="flex justify-center">
          <Checkbox
            className={HEADER_CHECKBOX_CLASS}
            checked={allSelected}
            onCheckedChange={() => toggleAll(visibleItems)}
            disabled={visibleItems.length === 0}
            aria-label={t('goodsImportSelectedCount', {
              count: selectedItems.size,
            })}
          />
        </div>
      ) : (
        <div className="flex justify-center">{t('goodsColumnIndex')}</div>
      ),
    render: item =>
      activeTab === 'ALL' ? (
        <div className="flex justify-center">
          <Checkbox
            className={CHECKBOX_CLASS}
            checked={selectedItems.has(item.id)}
            onCheckedChange={() => toggleSelected(item)}
            aria-label={item.name}
          />
        </div>
      ) : (
        <div
          className="flex justify-center text-xs"
          style={{color: COLOR.grey}}
        >
          {rowNumberById.get(item.id)}
        </div>
      ),
  };

  return column;
}

/** Columns of the catalogue table, mirroring the portal's goods grid minus quantities and prices. */
export function goodsCatalogColumns(
  options: CatalogColumnsOptions,
): DataTableColumn<GoodsCatalogItem>[] {
  const {t} = options;

  return [
    selectColumn(options),
    textColumn(
      'itemCode',
      t('goodsColumnItemCode'),
      '9%',
      item => item.itemCode,
    ),
    textColumn('hsCode', t('goodsColumnHsCode'), '8%', item => item.hsCode),
    textColumn(
      'description',
      t('goodsColumnDescription'),
      '33%',
      item => item.name,
    ),
    textColumn('originCountry', t('goodsColumnOriginCountry'), '10%', item =>
      formatCountry(item.originCountryCode),
    ),
    textColumn('unit1', t('goodsColumnUnit1'), '6%', item => item.unit1Code),
    textColumn('unit2', t('goodsColumnUnit2'), '6%', item => item.unit2Code),
    textColumn(
      'importTariffCode',
      t('goodsColumnImportTariffCode'),
      '12%',
      item => item.importTariffCode,
    ),
    textColumn(
      'vatTariffCode',
      t('goodsColumnVatTariffCode'),
      '12%',
      item => item.vatTariffCode,
    ),
  ];
}
