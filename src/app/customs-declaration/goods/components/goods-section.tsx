'use client'

import { useService } from '@logiup/frontend-core/react'
import { ListPlus } from '@logiup/icons'
import { toast } from '@logiup/ui'
import { useMemo, useState } from 'react'

import { CUSTOMS_DECLARATION_SERVICE } from '@/modules/customs-declaration'
import { COLOR } from '@/shared/ui/design-tokens'
import { useT } from '@/app/customs-declaration/i18n/i18n'

import { useGoodsEdit } from '../hooks/use-goods-edit'
import { useGoodsItems } from '../hooks/use-goods-items'
import { GoodsCatalogImportDialog } from './goods-catalog-import/goods-catalog-import-dialog'
import { GoodsSaveIndicator } from './goods-save-indicator'
import { GoodsTable } from './goods-table'

/** "Danh sách hàng hóa" card: title, the import button, the auto-save status and the goods grid. */
export function GoodsSection({ shipmentId }: { shipmentId: string }) {
  const t = useT()
  const service = useService(CUSTOMS_DECLARATION_SERVICE)
  const goods = useGoodsItems(service, shipmentId)
  const revision = goods.declaration?.revision ?? null
  const edit = useGoodsEdit(service, shipmentId, revision, goods.items, (effect) => {
    if (effect.toast) toast[effect.toast.tone](effect.toast.message)
  })
  const [importOpen, setImportOpen] = useState(false)
  const editor = useMemo(
    () => ({ valueOf: edit.valueOf, isInvalid: edit.isInvalid, onChange: edit.setField, onBlur: edit.flush }),
    [edit.valueOf, edit.isInvalid, edit.setField, edit.flush],
  )

  return (
    <section className="flex flex-col gap-3 rounded-lg bg-card p-4 shadow-[0_2px_4px_0_rgba(0,0,0,0.1)]">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-bold">{t('goodsSectionTitle')}</h2>
        <button
          type="button"
          onClick={() => setImportOpen(true)}
          disabled={revision === null || edit.hasUnsaved}
          className="flex h-8 cursor-pointer items-center gap-2 rounded-[6px] px-3 text-[13px] font-semibold text-white transition-[filter,transform] hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
          style={{ backgroundColor: COLOR.tableHeader }}
        >
          <ListPlus className="size-4" aria-hidden="true" />
          {t('goodsImportButton')}
        </button>
      </div>
      <GoodsSaveIndicator status={edit.status} onRetry={edit.flush} />
      <GoodsTable
        items={goods.items}
        editor={editor}
        loading={goods.loading}
        loadError={goods.error}
        onRetry={goods.reload}
        hasMore={goods.hasMore}
        loadingMore={goods.loadingMore}
        loadMoreError={goods.loadMoreError}
        onLoadMore={goods.loadMore}
      />
      {importOpen && (
        <GoodsCatalogImportDialog
          shipmentId={shipmentId}
          expectedRevision={revision}
          onClose={() => setImportOpen(false)}
        />
      )}
    </section>
  )
}
