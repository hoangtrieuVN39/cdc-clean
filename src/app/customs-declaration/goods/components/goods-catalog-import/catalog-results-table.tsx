'use client'

import { PackageOpen } from '@logiup/icons'
import { DataTable, Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle, TooltipProvider } from '@logiup/ui'
import { useMemo } from 'react'

import { COLOR } from '@/shared/ui/design-tokens'
import { useT } from '@/app/customs-declaration/i18n/i18n'
import { HEADER_ROW_HEIGHT_PX, HEADER_ROW_STYLE, HEADER_TEXT_CLASS, ROW_CLASS } from '../table-style'
import { goodsCatalogColumns } from './goods-catalog-columns'
import { useCatalog } from './hooks/use-catalog'

/** Current catalogue result page, with selection and cursor paging scoped to this dialog. */
export function CatalogResultsTable() {
  const t = useT()
  const { loading, loadError, activeTab, visibleItems, reload, hasMore, loadingMore, loadMoreError, loadMore } = useCatalog()
  const columns = useMemo(() => goodsCatalogColumns({ t, activeTab, visibleItems }), [t, activeTab, visibleItems])

  if (loadError !== null && loadError !== undefined) {
    return (
      <div role="alert" className="mx-2 flex items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2" style={{ borderColor: COLOR.orange, color: COLOR.orange }}>
        <p className="text-sm">{t('goodsImportLoadFailed')}</p>
        <button type="button" onClick={reload} className="cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-bold" style={{ borderColor: COLOR.orange }}>
          {t('retry')}
        </button>
      </div>
    )
  }

  return (
    <TooltipProvider delayDuration={150}>
      <div className="min-h-0 flex-1 overflow-hidden border-[0.5px] bg-card" style={{ borderColor: COLOR.tableBorder }}>
        <DataTable
          key={activeTab}
          columns={columns}
          data={visibleItems}
          rowKey={(item) => item.id}
          getRowLabel={(item) => item.name}
          loading={loading}
          skeletonRowCount={10}
          estimatedRowHeight={58}
          hasMore={hasMore}
          isLoadingMore={loadingMore}
          onEndReached={loadMore}
          loadingMoreLabel={t('goodsLoadingMore')}
          rowClassName={() => ROW_CLASS}
          headerRowStyle={HEADER_ROW_STYLE}
          headerRowHeight={HEADER_ROW_HEIGHT_PX}
          headerTextClassName={HEADER_TEXT_CLASS}
          emptyState={
            <Empty className="py-6">
              <EmptyHeader>
                <EmptyMedia variant="icon"><PackageOpen /></EmptyMedia>
                <EmptyTitle>{t('goodsImportEmpty')}</EmptyTitle>
                <EmptyDescription>{t('goodsImportEmptyDescription')}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          }
        />
      </div>
      {loadMoreError !== null && loadMoreError !== undefined && <CatalogLoadMoreError />}
    </TooltipProvider>
  )
}

function CatalogLoadMoreError() {
  const t = useT()
  const { loadMore } = useCatalog()
  return (
    <div role="alert" className="flex items-center justify-between gap-2 px-3 py-1.5" style={{ color: COLOR.orange }}>
      <p className="text-xs">{t('goodsLoadMoreFailed')}</p>
      <button type="button" onClick={loadMore} className="cursor-pointer rounded-lg border px-3 py-1 text-xs font-bold" style={{ borderColor: COLOR.orange }}>
        {t('retry')}
      </button>
    </div>
  )
}
