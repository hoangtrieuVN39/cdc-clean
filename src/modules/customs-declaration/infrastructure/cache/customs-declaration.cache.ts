import {
  mapInfinitePages,
  updateAfterWrite,
  type InfiniteData,
  type QueryClient,
  type QueryKey,
} from '@/lib/infrastructure/query-client'

import type { GoodsCatalogQuery, GoodsItemPage, UpdateGoodsItemInput } from '../../application'
import { CustomsDeclaration, GoodsItem } from '../../domain'

type GoodsItemPages = InfiniteData<GoodsItemPage, string | undefined>

const ROOT = 'customs-declaration'

function patchItems(items: GoodsItem[], updates: ReadonlyMap<string, UpdateGoodsItemInput>): GoodsItem[] {
  if (!items.some((item) => updates.has(item.id))) return items
  return items.map((item) => {
    const update = updates.get(item.id)
    return update
      ? new GoodsItem({
          id: item.id,
          position: item.position,
          itemCode: update.itemCode,
          hsCode: update.hsCode,
          description: update.description,
        })
      : item
  })
}

/**
 * The customs-declaration slice of the app's `QueryClient`: its keys, and how each write keeps the
 * cache in step. HTTP and mock repositories share it, so both behave the same.
 *
 * Each write result goes in through `updateAfterWrite`, so a shipment read that left the server
 * before the write cannot replace it.
 */
export class CustomsDeclarationCache {
  constructor(private readonly client: QueryClient) {}

  shipmentKey(shipmentId: string): QueryKey {
    return [ROOT, shipmentId]
  }

  declarationKey(shipmentId: string): QueryKey {
    return [ROOT, shipmentId, 'declaration']
  }

  goodsItemsKey(shipmentId: string, pageSize?: number): QueryKey {
    const key = [ROOT, shipmentId, 'goods-items']
    return pageSize === undefined ? key : [...key, pageSize]
  }

  catalogKey(shipmentId: string, query?: GoodsCatalogQuery): QueryKey {
    const key = [ROOT, shipmentId, 'goods-catalog']
    return query === undefined ? key : [...key, { q: query.q ?? '', limit: query.limit }]
  }

  /** Writes the new revision and edited rows into the cache; the catalogue's markers may have moved. */
  async applyGoodsItemsUpdate(shipmentId: string, revision: string, items: readonly UpdateGoodsItemInput[]): Promise<void> {
    const updates = new Map(items.map((item) => [item.id, item]))
    await updateAfterWrite(this.client, this.shipmentKey(shipmentId), () => {
      this.setRevision(shipmentId, revision)
      this.client.setQueriesData<GoodsItemPages>({ queryKey: this.goodsItemsKey(shipmentId) }, (data) =>
        mapInfinitePages(data, (page) => ({ ...page, items: patchItems(page.items, updates) })),
      )
    })
    void this.client.invalidateQueries({ queryKey: this.catalogKey(shipmentId) })
  }

  /** Caches the declaration an import returned; the goods list and catalogue must be read again. */
  async applyCatalogImport(shipmentId: string, declaration: CustomsDeclaration): Promise<void> {
    await updateAfterWrite(this.client, this.shipmentKey(shipmentId), () =>
      this.client.setQueryData(this.declarationKey(shipmentId), declaration),
    )
    void this.client.invalidateQueries({ queryKey: this.goodsItemsKey(shipmentId) })
    void this.client.invalidateQueries({ queryKey: this.catalogKey(shipmentId) })
  }

  /** Nothing cached for the shipment can be trusted any more: screens showing it refetch. */
  invalidateShipment(shipmentId: string): void {
    void this.client.invalidateQueries({ queryKey: this.shipmentKey(shipmentId) })
  }

  private setRevision(shipmentId: string, revision: string): void {
    this.client.setQueryData<CustomsDeclaration>(
      this.declarationKey(shipmentId),
      (current) => current && new CustomsDeclaration({ id: current.id, shipmentId: current.shipmentId, revision }),
    )
  }
}
