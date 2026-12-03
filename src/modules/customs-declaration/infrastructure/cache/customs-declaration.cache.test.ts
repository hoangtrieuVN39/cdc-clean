import { QueryObserver, type InfiniteData } from '@tanstack/query-core'
import { describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/lib/infrastructure/query-client'
import type { GoodsItemPage } from '../../application'
import { CustomsDeclaration, GoodsItem } from '../../domain'
import { CustomsDeclarationCache } from './customs-declaration.cache'

const declaration = (revision: string, shipmentId = 'a') =>
  new CustomsDeclaration({ id: `decl-${shipmentId}`, shipmentId, revision })
const goodsItem = (id: string, description: string) =>
  new GoodsItem({ id, position: 1, itemCode: null, hsCode: null, description })

function setup() {
  const client = createQueryClient()
  return { client, cache: new CustomsDeclarationCache(client) }
}

describe('CustomsDeclarationCache', () => {
  it('writes an update through to the declaration and every loaded goods page', async () => {
    const { client, cache } = setup()
    client.setQueryData(cache.declarationKey('a'), declaration('1'))
    client.setQueryData<InfiniteData<GoodsItemPage, string | undefined>>(cache.goodsItemsKey('a', 50), {
      pages: [
        { items: [goodsItem('g-1', 'old')], nextCursor: 'two' },
        { items: [goodsItem('g-2', 'kept')], nextCursor: null },
      ],
      pageParams: [undefined, 'two'],
    })

    await cache.applyGoodsItemsUpdate('a', '2', [{ id: 'g-1', itemCode: 'AT-001', hsCode: null, description: 'new' }])

    expect(client.getQueryData<CustomsDeclaration>(cache.declarationKey('a'))?.revision).toBe('2')
    const pages = client.getQueryData<InfiniteData<GoodsItemPage>>(cache.goodsItemsKey('a', 50))?.pages ?? []
    expect(pages.flatMap((page) => page.items.map((item) => item.description))).toEqual(['new', 'kept'])
    expect(client.getQueryState(cache.goodsItemsKey('a', 50))?.isInvalidated).toBe(false)
  })

  it('does not let a read that started before the write replace what the write cached', async () => {
    const { client, cache } = setup()
    let releaseFirstRead: ((value: CustomsDeclaration) => void) | undefined
    let reads = 0
    const observer = new QueryObserver(client, {
      queryKey: cache.declarationKey('a'),
      queryFn: () => {
        reads += 1
        if (reads === 1) return new Promise<CustomsDeclaration>((resolve) => (releaseFirstRead = resolve))
        return Promise.resolve(declaration('2'))
      },
    })
    const unsubscribe = observer.subscribe(() => undefined)
    await vi.waitFor(() => expect(releaseFirstRead).toBeDefined())

    await cache.applyGoodsItemsUpdate('a', '2', [])
    releaseFirstRead?.(declaration('1'))

    await vi.waitFor(() => expect(client.getQueryData<CustomsDeclaration>(cache.declarationKey('a'))?.revision).toBe('2'))
    expect(reads).toBe(2)
    unsubscribe()
  })

  it('invalidates the catalogue after an update, and the goods list too after an import', async () => {
    const { client, cache } = setup()
    const catalogKey = cache.catalogKey('a', { limit: 50 })
    client.setQueryData(catalogKey, { pages: [], pageParams: [] })
    client.setQueryData(cache.goodsItemsKey('a', 50), { pages: [], pageParams: [] })

    await cache.applyGoodsItemsUpdate('a', '2', [])
    expect(client.getQueryState(catalogKey)?.isInvalidated).toBe(true)
    expect(client.getQueryState(cache.goodsItemsKey('a', 50))?.isInvalidated).toBe(false)

    await cache.applyCatalogImport('a', declaration('3'))
    expect(client.getQueryData<CustomsDeclaration>(cache.declarationKey('a'))?.revision).toBe('3')
    expect(client.getQueryState(cache.goodsItemsKey('a', 50))?.isInvalidated).toBe(true)
  })

  it('invalidates everything cached for one shipment and nothing for another', async () => {
    const { client, cache } = setup()
    client.setQueryData(cache.declarationKey('a'), declaration('1'))
    client.setQueryData(cache.declarationKey('b'), declaration('1', 'b'))

    await cache.invalidateShipment('a')

    expect(client.getQueryState(cache.declarationKey('a'))?.isInvalidated).toBe(true)
    expect(client.getQueryState(cache.declarationKey('b'))?.isInvalidated).toBe(false)
  })
})
