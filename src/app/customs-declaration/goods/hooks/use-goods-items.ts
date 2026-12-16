import { useCallback, useEffect, useRef } from 'react'

import { CustomsDeclarationRevisionConflictError, type CustomsDeclaration, type CustomsDeclarationService, type GoodsItem } from '@/modules/customs-declaration'
import { useAsyncValue } from '@/shared/hooks/use-async-value'
import { useCursorPages, type CursorPage } from '@/shared/hooks/use-cursor-pages'

export interface GoodsItemsState {
  declaration: CustomsDeclaration | null
  /** Only set when every visible page was loaded under this observed declaration revision. */
  writeRevision: string | null
  items: GoodsItem[]
  /** Nothing to show yet. */
  loading: boolean
  /** The first load failed; once rows are shown a failed refetch keeps them and stays silent. */
  error: unknown
  loadingMore: boolean
  loadMoreError: unknown
  /** False after a failed page, so the table does not retry it in a loop; `loadMore` is the retry. */
  hasMore: boolean
  loadMore: () => void
  reload: () => void
}

/**
 * HOOK: the declaration and its goods rows. Reads go through the service, whose repository caches them;
 * saves and imports keep that cache in step and publish an event, on which this hook reads again.
 */
export function useGoodsItems(
  service: Pick<CustomsDeclarationService, 'getDeclaration' | 'listGoodsItems' | 'subscribe'>,
  shipmentId: string,
): GoodsItemsState {
  const declaration = useAsyncValue(
    shipmentId,
    useCallback((signal: AbortSignal) => service.getDeclaration(shipmentId, signal), [service, shipmentId]),
  )
  const pageRevisions = useRef(new WeakMap<CursorPage<GoodsItem>, CustomsDeclaration>())
  const repairing = useRef(false)
  const goods = useCursorPages(
    shipmentId,
    useCallback(async (cursor: string | undefined, signal: AbortSignal, previousPage?: CursorPage<GoodsItem>) => {
      const before = await service.getDeclaration(shipmentId, signal)
      signal.throwIfAborted()
      const parent = previousPage && pageRevisions.current.get(previousPage)
      if (cursor !== undefined && (parent?.id !== before.id || parent.revision !== before.revision)) {
        throw new CustomsDeclarationRevisionConflictError()
      }
      const page = { ...await service.listGoodsItems(shipmentId, cursor, signal) }
      const after = await service.getDeclaration(shipmentId, signal)
      if (before.id !== after.id || before.revision !== after.revision) throw new CustomsDeclarationRevisionConflictError()
      pageRevisions.current.set(page, before)
      return page
    }, [service, shipmentId]),
  )

  const reloadDeclaration = declaration.reload
  const { reset: resetGoods } = goods

  useEffect(
    () =>
      service.subscribe(shipmentId, (event) => {
        if (event === 'DECLARATION_UPDATED') reloadDeclaration()
        else if (event === 'GOODS_ITEMS_UPDATED' || event === 'GOODS_ITEMS_INVALIDATED') {
          repairing.current = false
          resetGoods()
        }
      }),
    [service, shipmentId, reloadDeclaration, resetGoods],
  )

  const reload = useCallback(() => {
    reloadDeclaration()
    if (!goods.loading) {
      repairing.current = false
      resetGoods()
    }
  }, [reloadDeclaration, resetGoods, goods.loading])

  const loadedDeclaration = declaration.value
  const revision = loadedDeclaration?.revision ?? null
  const paired = revision !== null && goods.pages?.every(page => {
    const marker = pageRevisions.current.get(page)
    return marker?.revision === revision && marker.id === loadedDeclaration?.id
  })
  const stale = goods.refreshError instanceof CustomsDeclarationRevisionConflictError ||
    goods.loadMoreError instanceof CustomsDeclarationRevisionConflictError
  useEffect(() => {
    if (goods.refreshing || goods.loadingMore) return
    if (paired && !stale) repairing.current = false
    else if (!repairing.current && (stale || (loadedDeclaration && goods.pages && !goods.refreshError))) {
      repairing.current = true
      reloadDeclaration()
      resetGoods()
    }
  }, [goods.refreshing, goods.loadingMore, goods.pages, goods.refreshError, loadedDeclaration, paired, stale, reloadDeclaration, resetGoods])
  const writeRevision = paired && !goods.refreshing && !goods.loadingMore && !goods.refreshError && !stale ? revision : null

  return {
    declaration: declaration.value ?? null,
    writeRevision,
    items: goods.items,
    loading: declaration.loading || goods.loading,
    error: declaration.error || declaration.reloadError || goods.error || goods.refreshError || null,
    loadingMore: goods.loadingMore,
    loadMoreError: goods.loadMoreError,
    hasMore: goods.hasMore,
    loadMore: goods.loadMore,
    reload,
  }
}
