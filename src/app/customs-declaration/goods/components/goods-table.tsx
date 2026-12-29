'use client';

import {PackageOpen} from '@logiup/icons';
import {
  DataTable,
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  type DataTableColumn,
} from '@logiup/ui';
import {useMemo} from 'react';

import type {GoodsItem} from '@/modules/customs-declaration';
import type {PaginatedList} from '@/shared/hooks/use-cursor-pagination';
import {COLOR} from '@/shared/ui/design-tokens';
import {EditableCell} from '@/shared/ui/editable-cell';
import {LoadErrorBanner} from '@/shared/ui/load-error-banner';
import {
  HEADER_ROW_HEIGHT_PX,
  HEADER_ROW_STYLE,
  HEADER_TEXT_CLASS,
  ROW_CLASS,
} from '@/shared/ui/table-style';
import {useT} from '@/app/customs-declaration/i18n/i18n';

import type {GoodsEditState} from '../model/goods-edit-draft';
import {GoodsSaveIndicator} from './goods-save-indicator';

const TABLE_CONFIG = {
  rowKey: (item: GoodsItem) => item.id,
  getRowLabel: (item: GoodsItem) => item.description ?? item.id,
  rowClassName: () => ROW_CLASS,
  skeletonRowCount: 5,
  estimatedRowHeight: 44,
  headerRowStyle: HEADER_ROW_STYLE,
  headerRowHeight: HEADER_ROW_HEIGHT_PX,
  headerTextClassName: HEADER_TEXT_CLASS,
} as const;

const EDITABLE_COLUMNS = [
  {field: 'itemCode', headerKey: 'goodsColumnItemCode', width: '15%'},
  {field: 'hsCode', headerKey: 'goodsColumnHsCode', width: '15%'},
  {field: 'description', headerKey: 'goodsColumnDescription', width: '64%'},
] as const;

interface GoodsTableProps {
  goodsItems: PaginatedList<GoodsItem>;
  goodsEdit: GoodsEditState;
}

/** Goods-row table with editable cells and the save status above it. */
export function GoodsTable({goodsItems, goodsEdit}: GoodsTableProps) {
  const t = useT();

  // Define columns. Position is read-only and the remaining fields are editable.
  const columns = useMemo<DataTableColumn<GoodsItem>[]>(
    () => [
      {
        key: 'position',
        header: (
          <div className="flex justify-center">{t('goodsColumnIndex')}</div>
        ),
        width: '6%',
        render: item => (
          <div className="flex justify-center text-xs">{item.position}</div>
        ),
      },
      ...EDITABLE_COLUMNS.map(({field, headerKey, width}) => ({
        key: field,
        header: t(headerKey),
        width,
        render: (item: GoodsItem) => (
          <EditableCell
            value={goodsEdit.valueOf(item, field)}
            label={t('goodsEditCellLabel', {
              column: t(headerKey),
              position: item.position,
            })}
            unsaved={goodsEdit.isUnsaved(item, field)}
            invalid={goodsEdit.isInvalid(item, field)}
            errorText={t('goodsEditHsCodeInvalid')}
            onChange={value => goodsEdit.setField(item, field, value)}
          />
        ),
      })),
    ],
    [
      t,
      goodsEdit.valueOf,
      goodsEdit.isUnsaved,
      goodsEdit.isInvalid,
      goodsEdit.setField,
    ],
  );

  const emptyState = (
    <Empty className="py-6">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <PackageOpen />
        </EmptyMedia>
        <EmptyTitle>{t('goodsEmpty')}</EmptyTitle>
      </EmptyHeader>
    </Empty>
  );

  // Show a retry banner when the first page fails.
  if (goodsItems.error != null) {
    return (
      <LoadErrorBanner
        message={t('goodsLoadFailed')}
        retryLabel={t('retry')}
        onRetry={goodsItems.reload}
        className="rounded-lg border"
      />
    );
  }

  return (
    <>
      <GoodsSaveIndicator status={goodsEdit.status} onRetry={goodsEdit.save} />
      <div
        className="flex h-[420px] flex-col overflow-hidden border-[0.5px] bg-card"
        style={{borderColor: COLOR.tableBorder}}
      >
        <div className="min-h-0 flex-1">
          <DataTable
            {...TABLE_CONFIG}
            columns={columns}
            data={goodsItems.items}
            loading={goodsItems.loading}
            isLoadingMore={goodsItems.loadingMore}
            // DataTable refires onEndReached while hasMore is true, so a failed page must wait for the retry button.
            hasMore={goodsItems.hasMore && goodsItems.loadMoreError == null}
            onEndReached={goodsItems.loadMore}
            emptyState={emptyState}
          />
        </div>
        {goodsItems.loadMoreError != null && (
          <LoadErrorBanner
            message={t('goodsLoadFailed')}
            retryLabel={t('retry')}
            onRetry={goodsItems.loadMore}
            disabled={goodsItems.loadingMore}
            className="border-t"
          />
        )}
      </div>
    </>
  );
}
