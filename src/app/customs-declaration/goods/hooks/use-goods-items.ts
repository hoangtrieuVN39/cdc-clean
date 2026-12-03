import { useEffect, useMemo, useSyncExternalStore } from 'react'

import type { CustomsDeclarationService, GoodsItemsSnapshot } from '@/modules/customs-declaration'

const PAGE_SIZE = 50

export interface GoodsItemsState extends GoodsItemsSnapshot {
  loadMore: () => void
  reload: () => void
}

export function useGoodsItems(
  service: Pick<CustomsDeclarationService, 'openGoodsItems'>,
  shipmentId: string,
): GoodsItemsState {
  const reader = useMemo(() => service.openGoodsItems(shipmentId, PAGE_SIZE), [service, shipmentId])
  const snapshot = useSyncExternalStore(reader.subscribe, reader.getSnapshot, reader.getSnapshot)
  useEffect(reader.connect, [reader])
  return { ...snapshot, loadMore: reader.loadMore, reload: reader.reload }
}
