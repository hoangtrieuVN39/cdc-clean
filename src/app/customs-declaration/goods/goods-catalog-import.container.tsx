'use client'

import { useService } from '@logiup/frontend-core/react'
import { toast } from '@logiup/ui'

import { GOODS_CATALOG_SERVICE, IMPORT_GOODS_FROM_CATALOG_USE_CASE } from '@/modules/customs-declaration'
import { GoodsCatalogImportDialog } from './components/goods-catalog-import/goods-catalog-import-dialog'
import { useGoodsCatalogImport } from './hooks/use-goods-catalog-import'

interface GoodsCatalogImportContainerProps {
  shipmentId: string
  expectedRevision: string | null
  onImported?: () => void
  onConflict: () => void
  onClose: () => void
}

/** FEATURE CONTAINER: the import dialog. Mounted only while open, so each opening starts fresh. */
export function GoodsCatalogImportContainer({ shipmentId, expectedRevision, onImported, onConflict, onClose }: GoodsCatalogImportContainerProps) {
  const state = useGoodsCatalogImport(
    useService(GOODS_CATALOG_SERVICE),
    useService(IMPORT_GOODS_FROM_CATALOG_USE_CASE),
    shipmentId,
    expectedRevision,
  )

  const handleImport = async () => {
    const effect = await state.submit()
    if (effect.toast) toast[effect.toast.tone](effect.toast.message)
    if (effect.imported) onImported?.()
    if (effect.reloadCatalog) {
      // The declaration moved on: reload it (new revision) and the catalogue's "already added" marks.
      onConflict()
      state.reload()
    }
    if (effect.close) onClose()
  }

  return (
    <GoodsCatalogImportDialog
      loading={state.loading}
      loadError={state.loadError}
      loadingMore={state.loadingMore}
      loadMoreError={state.loadMoreError}
      hasMore={state.hasMore}
      search={state.search}
      activeTab={state.activeTab}
      visibleItems={state.visibleItems}
      selectedIds={state.selectedIds}
      hasUnsavedChanges={state.hasUnsavedChanges}
      importing={state.importing}
      canImport={state.canImport}
      onSearchChange={state.setSearch}
      onTabChange={state.setActiveTab}
      onToggle={state.toggleSelected}
      onToggleAll={state.toggleAll}
      onReload={state.reload}
      onLoadMore={state.loadMore}
      onImport={() => void handleImport()}
      onClose={onClose}
    />
  )
}
