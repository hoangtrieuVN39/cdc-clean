'use client'

import { useService } from '@logiup/frontend-core/react'
import { toast } from '@logiup/ui'
import { useMemo, useState } from 'react'

import { CUSTOMS_DECLARATION_SERVICE } from '@/modules/customs-declaration'
import { useGoodsEdit } from './hooks/use-goods-edit'
import { useGoodsItems } from './hooks/use-goods-items'

import { GoodsSection } from './components/goods-section'
import { GoodsCatalogImportContainer } from './goods-catalog-import.container'

/** FEATURE CONTAINER: the goods section of a shipment's customs declaration. */
export function GoodsSectionContainer({ shipmentId }: { shipmentId: string }) {
  const customsDeclarationService = useService(CUSTOMS_DECLARATION_SERVICE)
  const goods = useGoodsItems(customsDeclarationService, shipmentId)
  const edit = useGoodsEdit(
    customsDeclarationService,
    shipmentId,
    goods.declaration?.revision ?? null,
    goods.items,
    (effect) => {
      if (effect.toast) toast[effect.toast.tone](effect.toast.message)
      if (effect.reload) goods.reload()
    },
  )
  const [importOpen, setImportOpen] = useState(false)

  const editor = useMemo(
    () => ({ valueOf: edit.valueOf, isInvalid: edit.isInvalid, onChange: edit.setField, onBlur: edit.flush }),
    [edit.valueOf, edit.isInvalid, edit.setField, edit.flush],
  )

  return (
    <GoodsSection
      items={goods.items}
      editor={editor}
      loading={goods.loading}
      loadError={goods.error}
      canImport={goods.declaration !== null && !edit.hasUnsaved}
      onRetry={goods.reload}
      hasMore={goods.hasMore}
      loadingMore={goods.loadingMore}
      loadMoreError={goods.loadMoreError}
      onLoadMore={goods.loadMore}
      onOpenImport={() => setImportOpen(true)}
      saveStatus={{ status: edit.status, onRetry: edit.flush }}
      importDialog={
        importOpen && (
          <GoodsCatalogImportContainer
            shipmentId={shipmentId}
            expectedRevision={goods.declaration?.revision ?? null}
            onConflict={goods.reload}
            onClose={() => setImportOpen(false)}
          />
        )
      }
    />
  )
}
