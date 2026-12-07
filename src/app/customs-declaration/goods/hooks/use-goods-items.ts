import { useCallback, useEffect } from 'react'

import type { CustomsDeclaration, CustomsDeclarationService, GoodsItem } from '@/modules/customs-declaration'
import { useAsyncValue } from '@/shared/hooks/use-async-value'
import { useCursorPages } from '@/shared/hooks/use-cursor-pages'

export interface GoodsItemsState {
  declaration: CustomsDeclaration | null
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
  const goods = useCursorPages(
    shipmentId,
    useCallback(
      (cursor: string | undefined, signal: AbortSignal) => service.listGoodsItems(shipmentId, cursor, signal),
      [service, shipmentId],
    ),
  )

  const reloadDeclaration = declaration.reload
  const { reread: rereadGoods, reset: resetGoods } = goods

  useEffect(
    () =>
      service.subscribe(shipmentId, (event) => {
        if (event === 'DECLARATION_UPDATED') reloadDeclaration()
        else if (event === 'GOODS_ITEMS_UPDATED') rereadGoods()
        else if (event === 'GOODS_ITEMS_INVALIDATED') resetGoods()
      }),
    [service, shipmentId, reloadDeclaration, rereadGoods, resetGoods],
  )

  const reload = useCallback(() => {
    reloadDeclaration()
    resetGoods()
  }, [reloadDeclaration, resetGoods])

  return {
    declaration: declaration.value ?? null,
    items: goods.items,
    loading: declaration.loading || goods.loading,
    error: declaration.error || goods.error || null,
    loadingMore: goods.loadingMore,
    loadMoreError: goods.loadMoreError,
    hasMore: goods.hasMore,
    loadMore: goods.loadMore,
    reload,
  }
}
