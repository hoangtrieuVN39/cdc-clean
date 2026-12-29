import {useCallback, useEffect} from 'react';

import type {CustomsDeclarationService} from '@/modules/customs-declaration';
import {useCursorPagination} from '@/shared/hooks/use-cursor-pagination';

/** Loads paginated goods rows and keeps the visible rows in sync with cache events. */
export function useGoodsItems(
  customsDeclarationService: Pick<
    CustomsDeclarationService,
    'listGoodsItems' | 'refreshGoodsItems' | 'subscribe'
  >,
  shipmentId: string,
) {
  const {setItems, reset, ...pagination} = useCursorPagination(
    shipmentId,
    (cursor, signal) =>
      customsDeclarationService.listGoodsItems(shipmentId, cursor, signal),
    item => item.id,
  );

  useEffect(
    () =>
      customsDeclarationService.subscribe(shipmentId, event => {
        if (event.type === 'GOODS_ITEMS_INVALIDATED') {
          reset();
        }

        if (event.type === 'GOODS_ITEMS_UPDATED') {
          const updatedItemsById = new Map(
            event.items.map(updatedItem => [updatedItem.id, updatedItem]),
          );

          setItems(currentItems =>
            currentItems.map(item => {
              const updatedItem = updatedItemsById.get(item.id);

              return updatedItem ? item.withEdits(updatedItem) : item;
            }),
          );
        }
      }),
    [customsDeclarationService, reset, setItems, shipmentId],
  );

  const reload = useCallback(
    () => customsDeclarationService.refreshGoodsItems(shipmentId),
    [customsDeclarationService, shipmentId],
  );

  return {...pagination, reload};
}
