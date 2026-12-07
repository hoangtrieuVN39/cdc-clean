import { describe, expect, it } from 'vitest'

import type { UpdateGoodsItemsRequest } from '../dto/customs-declaration.dto'
import { CustomsDeclarationService } from './customs-declaration.service'

const request: UpdateGoodsItemsRequest = {
  expectedRevision: '4',
  items: [{ id: 'goods-1', itemCode: 'AT-002', hsCode: '61091000', description: 'Áo thun mới' }],
}

describe('CustomsDeclarationService', () => {
  it('updates the selected goods rows through the repository', async () => {
    const calls: Array<{ shipmentId: string; request: UpdateGoodsItemsRequest; signal?: AbortSignal }> = []
    const service = new CustomsDeclarationService({
      updateGoodsItems: async (
        shipmentId: string,
        updateRequest: UpdateGoodsItemsRequest,
        signal?: AbortSignal,
      ) => {
        calls.push({ shipmentId, request: updateRequest, signal })
        return { revision: '5' }
      },
      getDeclaration: async () => Promise.reject(new Error('not used')),
      listGoodsItems: async () => Promise.reject(new Error('not used')),
      subscribe: () => () => undefined,
    })

    await expect(service.updateGoodsItems('shipment-1', request)).resolves.toEqual({ revision: '5' })
    expect(calls).toEqual([{ shipmentId: 'shipment-1', request, signal: undefined }])
  })
})
