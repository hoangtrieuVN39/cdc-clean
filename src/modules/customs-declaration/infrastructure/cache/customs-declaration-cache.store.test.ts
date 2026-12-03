import { describe, expect, it, vi } from 'vitest'

import { InMemoryCacheManager } from '@/lib/infrastructure/cache-manager'
import { CustomsDeclaration } from '../../domain'
import { CustomsDeclarationCacheStore } from './customs-declaration-cache.store'

const declaration = (revision: string) => new CustomsDeclaration({ id: 'decl-1', shipmentId: 'ship-1', revision })

describe('CustomsDeclarationCacheStore', () => {
  it('ignores a read result taken before the shipment was written or invalidated', () => {
    const store = new CustomsDeclarationCacheStore(new InMemoryCacheManager())
    const readEpoch = store.epoch('ship-1')

    store.applyGoodsItemsUpdate('ship-1', '2', [])
    store.invalidateShipment('ship-1')

    expect(store.setDeclaration('ship-1', declaration('1'), readEpoch)).toBe(false)
    expect(store.getDeclaration('ship-1')).toBeNull()
    expect(store.setDeclaration('ship-1', declaration('3'), store.epoch('ship-1'))).toBe(true)
    expect(store.getDeclaration('ship-1')?.revision).toBe('3')
  })

  it('keeps notifying goods listeners when one throws and reports the error', () => {
    const onListenerError = vi.fn()
    const store = new CustomsDeclarationCacheStore(new InMemoryCacheManager(), 'ns', onListenerError)
    const failure = new Error('listener bug')
    const healthy = vi.fn()
    store.subscribeGoodsItems('ship-1', () => {
      throw failure
    })
    store.subscribeGoodsItems('ship-1', healthy)

    expect(() => store.invalidateLists('ship-1')).not.toThrow()
    expect(healthy).toHaveBeenCalledWith('goods-invalidated')
    expect(onListenerError).toHaveBeenCalledWith(failure)
  })
})
