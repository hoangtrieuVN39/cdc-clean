import { useCallback, useEffect } from 'react'

import { type CustomsDeclaration, type CustomsDeclarationService, type GoodsItem } from '@/modules/customs-declaration'
import { useAsyncValue } from '@/shared/hooks/use-async-value'
import { useCursorPages } from '@/shared/hooks/use-cursor-pages'

export interface GoodsItemsState {
  declaration: CustomsDeclaration | null
  /** The revision last read; writes send it and Platform rejects them if it moved. */
  revision: string | null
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
 * Revision checks belong to Platform: a write carries the revision read here and a conflict reloads.
 */
export function useGoodsItems(
  service: Pick<CustomsDeclarationService, 'getDeclaration' | 'listGoodsItems' | 'subscribe'>,
  shipmentId: string,
): GoodsItemsState {
  const declaration = useAsyncValue(
    shipmentId,
    useCallback((signal: AbortSignal) => service.getDeclaration(shipmentId, signal), [service, shipmentId]),
  )
  const goods = useCursorPages(
    shipmentId,
    useCallback(
      (cursor: string | undefined, signal: AbortSignal) => service.listGoodsItems(shipmentId, cursor, signal),
      [service, shipmentId],
    ),
  )

  const reloadDeclaration = declaration.reload
  const { reset: resetGoods } = goods

  useEffect(
    () =>
      service.subscribe(shipmentId, (event) => {
        if (event === 'DECLARATION_UPDATED') reloadDeclaration()
        else if (event === 'GOODS_ITEMS_UPDATED' || event === 'GOODS_ITEMS_INVALIDATED') resetGoods()
      }),
    [service, shipmentId, reloadDeclaration, resetGoods],
  )

  const goodsLoading = goods.loading
  const reload = useCallback(() => {
    reloadDeclaration()
    if (!goodsLoading) resetGoods()
  }, [reloadDeclaration, resetGoods, goodsLoading])

  return {
    declaration: declaration.value ?? null,
    revision: declaration.value?.revision ?? null,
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
