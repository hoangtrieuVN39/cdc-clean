'use client'

import { useService } from '@logiup/frontend-core/react'
import { useLayoutEffect, useMemo, useState } from 'react'

import { GOODS_CATALOG_SERVICE, IMPORT_GOODS_FROM_CATALOG_USE_CASE } from '@/modules/customs-declaration'
import { useGoodsCatalogImport } from '../../hooks/use-goods-catalog-import'
import { useGoods } from '../../hooks/use-goods'
import { CatalogDialogControls } from './catalog-dialog-controls'
import { CatalogResultsTable } from './catalog-results-table'
import { GoodsCatalogImportToolbar } from './goods-catalog-import-toolbar'
import { CatalogContext } from './hooks/use-catalog'

interface GoodsCatalogImportDialogProps {
  shipmentId: string
  expectedRevision: string | null
  onClose: () => void
  onDepartureRisk: (blocked: boolean) => void
  unconfirmedImports: Set<string>
}

/** "Nhập danh sách hàng hóa": search, three tabs and a checkbox table over the goods catalogue. */
export function GoodsCatalogImportDialog({
  shipmentId, expectedRevision, onClose, onDepartureRisk, unconfirmedImports,
}: GoodsCatalogImportDialogProps) {
  const { enqueueImport } = useGoods()
  const catalog = useGoodsCatalogImport(
    useService(GOODS_CATALOG_SERVICE),
    useService(IMPORT_GOODS_FROM_CATALOG_USE_CASE),
    shipmentId,
    expectedRevision,
    enqueueImport,
    unconfirmedImports,
  )
  const [confirmingDiscard, setConfirmingDiscard] = useState(false)
  const blocksDeparture = catalog.importing || catalog.hasUnsavedChanges
  useLayoutEffect(() => {
    onDepartureRisk(blocksDeparture)
    return () => onDepartureRisk(false)
  }, [blocksDeparture, onDepartureRisk])
  
  const value = useMemo(() => catalog, [
    catalog.loading, catalog.loadError, catalog.loadingMore, catalog.loadMoreError,
    catalog.hasMore, catalog.loadMore, catalog.reload, catalog.search, catalog.setSearch,
    catalog.activeTab, catalog.setActiveTab, catalog.visibleItems, catalog.selectedIds,
    catalog.toggleSelected, catalog.toggleAll, catalog.hasUnsavedChanges, catalog.importing,
    catalog.canImport, catalog.submit,
  ])

  return (
    <CatalogContext.Provider value={value}>
      <CatalogDialogControls onClose={onClose} confirmingDiscard={confirmingDiscard} setConfirmingDiscard={setConfirmingDiscard}>
        <div className="flex min-h-0 flex-1 flex-col bg-card px-3 pt-4">
          <div className="flex min-h-0 flex-1 flex-col gap-3 bg-muted">
            <GoodsCatalogImportToolbar />
            <CatalogResultsTable />
          </div>
        </div>
      </CatalogDialogControls>
    </CatalogContext.Provider>
  )
}
