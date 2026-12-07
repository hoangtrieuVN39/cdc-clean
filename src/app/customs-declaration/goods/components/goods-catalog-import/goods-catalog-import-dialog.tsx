'use client'

import { useService } from '@logiup/frontend-core/react'
import { PackageOpen, X } from '@logiup/icons'
import {
  DataTable,
  Dialog,
  DialogContent,
  DialogTitle,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Spinner,
  TooltipProvider,
  toast,
} from '@logiup/ui'
import { useMemo, useState } from 'react'

import { GOODS_CATALOG_SERVICE, IMPORT_GOODS_FROM_CATALOG_USE_CASE } from '@/modules/customs-declaration'
import { ConfirmDialog } from '@/shared/ui/confirm-dialog'
import { COLOR } from '@/shared/ui/design-tokens'
import { useT } from '@/app/customs-declaration/i18n/i18n'
import { useGoodsCatalogImport } from '../../hooks/use-goods-catalog-import'

import { goodsCatalogColumns } from './goods-catalog-columns'
import { GoodsCatalogImportToolbar } from './goods-catalog-import-toolbar'
import { LoadMoreError } from '../load-more-error'
import { HEADER_ROW_HEIGHT_PX, HEADER_ROW_STYLE, HEADER_TEXT_CLASS, ROW_CLASS } from '../table-style'

const SECONDARY_BUTTON_CLASS =
  'flex h-8 w-[80px] cursor-pointer items-center justify-center rounded-[6px] bg-background text-[13px] font-semibold hover:bg-[var(--muted-foreground)]/10 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60'
const PRIMARY_BUTTON_CLASS =
  'flex h-8 w-[80px] cursor-pointer items-center justify-center gap-[7px] rounded-[6px] text-[13px] font-semibold text-white hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60'

interface GoodsCatalogImportDialogProps {
  shipmentId: string
  expectedRevision: string | null
  onClose: () => void
}

/** "Nhập danh sách hàng hóa": search, three tabs and a checkbox table over the goods catalogue. */
export function GoodsCatalogImportDialog({ shipmentId, expectedRevision, onClose }: GoodsCatalogImportDialogProps) {
  const t = useT()
  const catalog = useGoodsCatalogImport(
    useService(GOODS_CATALOG_SERVICE),
    useService(IMPORT_GOODS_FROM_CATALOG_USE_CASE),
    shipmentId,
    expectedRevision,
  )
  const { loading, loadError, activeTab, visibleItems, selectedIds, importing, toggleSelected, toggleAll } = catalog
  const [confirmingDiscard, setConfirmingDiscard] = useState(false)

  const requestClose = () => {
    if (catalog.hasUnsavedChanges && !importing) setConfirmingDiscard(true)
    else onClose()
  }

  const handleImport = async () => {
    const effect = await catalog.submit()
    if (effect.toast) toast[effect.toast.tone](effect.toast.message)
    if (effect.close) onClose()
  }

  const columns = useMemo(
    () =>
      goodsCatalogColumns({
        t,
        activeTab,
        visibleItems,
        selectedIds,
        onToggle: toggleSelected,
        onToggleAll: toggleAll,
      }),
    [t, activeTab, visibleItems, selectedIds, toggleSelected, toggleAll],
  )

  return (
    <>
      <Dialog
        open
        // Non-modal while the confirm prompt owns focus, so the two dialogs don't fight over it.
        modal={!confirmingDiscard}
        onOpenChange={(open) => {
          if (!open && !confirmingDiscard) requestClose()
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="flex h-[808px] max-h-[85vh] max-w-4xl min-w-0 flex-col gap-0 overflow-hidden rounded-none rounded-t-lg p-0 sm:max-w-[1320px] dark:ring-white/25"
        >
          <div className="flex h-[60px] shrink-0 items-center justify-between border-b px-6" style={{ borderColor: COLOR.tableBorder }}>
            <DialogTitle className="text-[20px] leading-none font-semibold text-foreground">{t('goodsImportTitle')}</DialogTitle>
            <button
              type="button"
              onClick={requestClose}
              aria-label={t('goodsImportCancel')}
              className="cursor-pointer rounded p-1 hover:bg-muted"
            >
              <X className="size-5" style={{ color: COLOR.grey }} />
            </button>
          </div>

          <div className="flex min-h-0 flex-1 flex-col bg-card px-3 pt-4">
            <div className="flex min-h-0 flex-1 flex-col gap-3 bg-muted">
              <GoodsCatalogImportToolbar
                search={catalog.search}
                onSearchChange={catalog.setSearch}
                activeTab={activeTab}
                onTabChange={catalog.setActiveTab}
                loading={loading}
                onReload={catalog.reload}
              />
              {loadError !== null && loadError !== undefined ? (
                <div
                  role="alert"
                  className="mx-2 flex items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2"
                  style={{ borderColor: COLOR.orange, color: COLOR.orange }}
                >
                  <p className="text-sm">{t('goodsImportLoadFailed')}</p>
                  <button
                    type="button"
                    onClick={catalog.reload}
                    className="cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-bold"
                    style={{ borderColor: COLOR.orange }}
                  >
                    {t('retry')}
                  </button>
                </div>
              ) : (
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
                      hasMore={catalog.hasMore}
                      isLoadingMore={catalog.loadingMore}
                      onEndReached={catalog.loadMore}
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
                            <EmptyTitle>{t('goodsImportEmpty')}</EmptyTitle>
                            <EmptyDescription>{t('goodsImportEmptyDescription')}</EmptyDescription>
                          </EmptyHeader>
                        </Empty>
                      }
                    />
                  </div>
                  {catalog.loadMoreError !== null && catalog.loadMoreError !== undefined && (
                    <LoadMoreError onRetry={catalog.loadMore} />
                  )}
                </TooltipProvider>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-end gap-3 px-6 pt-[22px] pb-[21px]">
            <button
              type="button"
              onClick={requestClose}
              disabled={importing}
              className={SECONDARY_BUTTON_CLASS}
              style={{ color: COLOR.grey, border: `1px solid ${COLOR.grey}` }}
            >
              {t('goodsImportCancel')}
            </button>
            <button
              type="button"
              onClick={() => void handleImport()}
              disabled={!catalog.canImport}
              className={PRIMARY_BUTTON_CLASS}
              style={{ backgroundColor: COLOR.tableHeader }}
            >
              {importing && <Spinner className="size-4" />}
              {t('goodsImportSave')}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {confirmingDiscard && (
        // Both dialogs portal their own blurred overlay; stacked, the blur compounds. Keep only one.
        <style>{'[data-slot="dialog-overlay"] { opacity: 0; }'}</style>
      )}

      <ConfirmDialog
        open={confirmingDiscard}
        variant="destructive"
        title={t('goodsImportUnsavedTitle')}
        description={t('goodsImportUnsavedDescription')}
        confirmLabel={t('goodsImportUnsavedConfirm')}
        cancelLabel={t('goodsImportUnsavedKeep')}
        onConfirm={() => {
          setConfirmingDiscard(false)
          onClose()
        }}
        onCancel={() => setConfirmingDiscard(false)}
      />
    </>
  )
}
