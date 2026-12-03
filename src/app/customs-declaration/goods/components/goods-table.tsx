'use client'

import { PackageOpen } from '@logiup/icons'
import {
  DataTable,
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  TooltipProvider,
  type DataTableColumn,
} from '@logiup/ui'
import { useMemo } from 'react'

import type { GoodsItem, GoodsItemEditField } from '@/modules/customs-declaration'
import { COLOR } from '@/shared/ui/design-tokens'
import { useT } from '@/app/customs-declaration/i18n/i18n'

import { GoodsCellInput } from './goods-cell-input'
import { LoadMoreError } from './load-more-error'
import { HEADER_ROW_HEIGHT_PX, HEADER_ROW_STYLE, HEADER_TEXT_CLASS, ROW_CLASS } from './table-style'

/** What the editable cells need; the feature's edit state hands it down, the table never owns it. */
export interface GoodsTableEditor {
  valueOf: (item: GoodsItem, field: GoodsItemEditField) => string
  isInvalid: (item: GoodsItem, field: GoodsItemEditField) => boolean
  onChange: (item: GoodsItem, field: GoodsItemEditField, value: string) => void
  onBlur: () => void
}

export interface GoodsTableProps {
  editor: GoodsTableEditor
  items: GoodsItem[]
  loading: boolean
  loadError: unknown
  onRetry: () => void
  hasMore: boolean
  loadingMore: boolean
  loadMoreError: unknown
  onLoadMore: () => void
}

/** The declaration's goods rows. Item code, HS code and description are inputs; the next page loads as the user nears the bottom. */
export function GoodsTable({ items, editor, loading, loadError, onRetry, hasMore, loadingMore, loadMoreError, onLoadMore }: GoodsTableProps) {
  const t = useT()

  const columns = useMemo<DataTableColumn<GoodsItem>[]>(() => {
    const editable = (
      field: GoodsItemEditField,
      headerKey: 'goodsColumnItemCode' | 'goodsColumnHsCode' | 'goodsColumnDescription',
      width: string,
    ): DataTableColumn<GoodsItem> => ({
      key: field,
      header: t(headerKey),
      width,
      render: (item) => (
        <GoodsCellInput
          value={editor.valueOf(item, field)}
          label={t('goodsEditCellLabel', { column: t(headerKey), position: item.position })}
          invalid={editor.isInvalid(item, field)}
          errorText={t('goodsEditHsCodeInvalid')}
          onChange={(value) => editor.onChange(item, field, value)}
          onBlur={editor.onBlur}
        />
      ),
    })
    return [
      {
        key: 'position',
        header: <div className="flex justify-center">{t('goodsColumnIndex')}</div>,
        width: '6%',
        render: (item) => <div className="flex justify-center text-xs">{item.position}</div>,
      },
      editable('itemCode', 'goodsColumnItemCode', '15%'),
      editable('hsCode', 'goodsColumnHsCode', '15%'),
      editable('description', 'goodsColumnDescription', '64%'),
    ]
  }, [t, editor])

  if (loadError !== null && loadError !== undefined) {
    return (
      <div
        role="alert"
        className="flex items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2"
        style={{ borderColor: COLOR.orange, color: COLOR.orange }}
      >
        <p className="text-sm">{t('goodsLoadFailed')}</p>
        <button
          type="button"
          onClick={onRetry}
          className="cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-bold"
          style={{ borderColor: COLOR.orange }}
        >
          {t('retry')}
        </button>
      </div>
    )
  }

  return (
    <TooltipProvider delayDuration={150}>
      <div className="h-[420px] overflow-hidden border-[0.5px] bg-card" style={{ borderColor: COLOR.tableBorder }}>
        <DataTable
          columns={columns}
          data={items}
          rowKey={(item) => item.id}
          getRowLabel={(item) => item.description ?? item.id}
          loading={loading}
          skeletonRowCount={5}
          estimatedRowHeight={44}
          hasMore={hasMore}
          isLoadingMore={loadingMore}
          onEndReached={onLoadMore}
          loadingMoreLabel={t('goodsLoadingMore')}
          rowClassName={() => ROW_CLASS}
          headerRowStyle={HEADER_ROW_STYLE}
          headerRowHeight={HEADER_ROW_HEIGHT_PX}
          headerTextClassName={HEADER_TEXT_CLASS}
          emptyState={
            <Empty className="py-6">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <PackageOpen />
                </EmptyMedia>
                <EmptyTitle>{t('goodsEmpty')}</EmptyTitle>
              </EmptyHeader>
            </Empty>
          }
        />
      </div>
      {loadMoreError !== null && loadMoreError !== undefined && <LoadMoreError onRetry={onLoadMore} />}
    </TooltipProvider>
  )
}
