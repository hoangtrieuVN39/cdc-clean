'use client'

import { useService } from '@logiup/frontend-core/react'
import { toast } from '@logiup/ui'
import { useEffect, useMemo, useState } from 'react'

import { CUSTOMS_DECLARATION_SERVICE } from '@/modules/customs-declaration'
import { useT } from '@/app/customs-declaration/i18n/i18n'
import { ConfirmDialog } from '@/shared/ui/confirm-dialog'

import { useGoodsEdit } from '../hooks/use-goods-edit'
import { useGoodsItems } from '../hooks/use-goods-items'
import { GoodsContext } from '../hooks/use-goods'
import { OpenCatalogButton } from './open-catalog-button'
import { GoodsCatalogImportDialog } from './goods-catalog-import/goods-catalog-import-dialog'
import { GoodsSaveIndicator } from './goods-save-indicator'
import { GoodsTable } from './goods-table'

interface GoodsSectionProps {
  shipmentId: string
  requestedShipment?: string
  onSwitchShipment?: (shipmentId: string) => void
  unconfirmedImports?: Set<string>
}

/** "Danh sách hàng hóa" card: title, import button, save status and goods grid. */
export function GoodsSection({
  shipmentId, requestedShipment = shipmentId, onSwitchShipment, unconfirmedImports,
}: GoodsSectionProps) {
  const t = useT()
  const service = useService(CUSTOMS_DECLARATION_SERVICE)
  const goods = useGoodsItems(service, shipmentId)

  const revision = goods.writeRevision

  const edit = useGoodsEdit(service, shipmentId, goods.declaration?.revision ?? null, goods.items, (effect) => {
    if (effect.toast) toast[effect.toast.tone](effect.toast.message)
  }, revision)

  const [importOpen, setImportOpen] = useState(false)
  const [localUnconfirmedImports] = useState(() => new Set<string>())
  const [importRisk, setImportRisk] = useState(false)
  const [declined, setDeclined] = useState<string | null>(null)
  const switchPending = requestedShipment !== shipmentId && requestedShipment !== declined
  const [guardedShipment, setGuardedShipment] = useState<string | null>(null)
  const hasDepartureRisk = edit.hasUnsaved || importRisk
  const showSwitch = switchPending && (hasDepartureRisk || guardedShipment === requestedShipment)
  useEffect(() => {
    if (declined !== null && requestedShipment !== declined) setDeclined(null)
    if (!switchPending) return
    if (showSwitch) setGuardedShipment(requestedShipment)
    else onSwitchShipment?.(requestedShipment)
  }, [requestedShipment, declined, switchPending, showSwitch, onSwitchShipment])
  useEffect(() => {
    if (!importRisk) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [importRisk])
  const context = useMemo(
    () => ({
      revision, items: goods.items, loading: goods.loading, error: goods.error,
      loadingMore: goods.loadingMore, loadMoreError: goods.loadMoreError, hasMore: goods.hasMore,
      loadMore: goods.loadMore, reload: goods.reload, valueOf: edit.valueOf,
      isInvalid: edit.isInvalid, setField: edit.setField, status: edit.status,
      hasUnsaved: edit.hasUnsaved,
      finishField: (...args: Parameters<typeof edit.finishField>) => { if (!switchPending) edit.finishField(...args) },
      enqueueImport: edit.enqueueImport,
    }),
    [revision, goods.items, goods.loading, goods.error, goods.loadingMore, goods.loadMoreError,
      goods.hasMore, goods.loadMore, goods.reload, edit.valueOf, edit.isInvalid, edit.setField,
      edit.status, edit.hasUnsaved, edit.finishField, edit.enqueueImport, switchPending],
  )

  return (
    <GoodsContext.Provider value={context}>
      <section className="flex flex-col gap-3 rounded-lg bg-card p-4 shadow-[0_2px_4px_0_rgba(0,0,0,0.1)]">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-bold">{t('goodsSectionTitle')}</h2>
          <OpenCatalogButton onOpen={() => setImportOpen(true)} />
        </div>
        <GoodsSaveIndicator />
        {edit.missingDrafts.size > 0 && (
          <div role="group" aria-label={t('goodsMissingDrafts')} className="rounded border border-border p-3">
            <p className="font-semibold">{t('goodsMissingDrafts')}</p>
            <ul className="flex flex-col gap-2">
              {[...edit.missingDrafts].map(([id, fields]) => (
                <li key={id} className="flex flex-wrap items-center gap-2">
                  {fields.itemCode !== undefined && <span>{t('goodsColumnItemCode')}: <span className="wrap-anywhere">{fields.itemCode}</span></span>}
                  {fields.hsCode !== undefined && <span>{t('goodsColumnHsCode')}: <span className="wrap-anywhere">{fields.hsCode}</span></span>}
                  {fields.description !== undefined && <span>{t('goodsColumnDescription')}: <span className="wrap-anywhere">{fields.description}</span></span>}
                  <button type="button" className="cursor-pointer underline" onClick={() => edit.discardDraft(id)}>
                    {t('goodsDiscardDraft')}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <GoodsTable />
        {importOpen && (
          <GoodsCatalogImportDialog
            shipmentId={shipmentId}
            expectedRevision={revision}
            onClose={() => setImportOpen(false)}
            onDepartureRisk={setImportRisk}
            unconfirmedImports={unconfirmedImports ?? localUnconfirmedImports}
          />
        )}
        <ConfirmDialog
          open={showSwitch}
          title={t('goodsChangeShipmentTitle')}
          description={t(importRisk ? 'goodsImportPendingDeparture' : 'goodsChangeShipmentDescription')}
          confirmLabel={t('goodsDiscardAndSwitch')}
          cancelLabel={t('goodsStay')}
          variant="destructive"
          onConfirm={() => onSwitchShipment?.(requestedShipment)}
          onCancel={() => { setGuardedShipment(null); setDeclined(requestedShipment) }}
        />
      </section>
    </GoodsContext.Provider>
  )
}
