import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'

import type { CustomsDeclaration, CustomsDeclarationService, GoodsItem } from '@/modules/customs-declaration'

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
 * HOOK: the declaration and its goods rows, read from the app's server-state cache. Saves and imports
 * update that cache in the repositories, so this hook only subscribes.
 */
export function useGoodsItems(
  service: Pick<CustomsDeclarationService, 'declarationQuery' | 'goodsItemsQuery'>,
  shipmentId: string,
): GoodsItemsState {
  const declaration = useQuery(useMemo(() => service.declarationQuery(shipmentId), [service, shipmentId]))
  const goods = useInfiniteQuery(useMemo(() => service.goodsItemsQuery(shipmentId), [service, shipmentId]))

  const items = useMemo(() => goods.data?.pages.flatMap((page) => page.items) ?? [], [goods.data])
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = goods

  const refetchDeclaration = declaration.refetch
  const refetchGoods = goods.refetch

  const loadMore = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage])

  const reload = useCallback(() => {
    void refetchDeclaration()
    void refetchGoods()
  }, [refetchDeclaration, refetchGoods])

  const firstLoadError = (declaration.data === undefined && declaration.error) || (goods.data === undefined && goods.error)

  return {
    declaration: declaration.data ?? null,
    items,
    loading: declaration.isPending || goods.isPending,
    error: firstLoadError || null,
    loadingMore: isFetchingNextPage,
    loadMoreError: isFetchNextPageError ? goods.error : null,
    hasMore: hasNextPage && !isFetchNextPageError,
    loadMore,
    reload,
  }
}
