// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { GoodsItem, type CustomsDeclarationService, type UpdateGoodsItemsRequest } from '@/modules/customs-declaration'

import { AUTOSAVE_DEBOUNCE_MS, useGoodsEdit } from './use-goods-edit'

const item = new GoodsItem({ id: 'g1', position: 1, itemCode: 'AT-001', hsCode: '61091000', description: 'Áo thun' })
const loadedItems = [item]

/** A service whose requests stay open until the test settles them. */
function controllableService() {
  const requests: UpdateGoodsItemsRequest[] = []
  const settle: Array<(revision: string) => void> = []
  const fail: Array<(error: unknown) => void> = []
  const service: Pick<CustomsDeclarationService, 'updateGoodsItems'> = {
    updateGoodsItems: (_shipmentId: string, request: UpdateGoodsItemsRequest) => {
      requests.push(request)
      const { promise, resolve, reject } = Promise.withResolvers<{ revision: string }>()
      settle.push((revision) => resolve({ revision }))
      fail.push(reject)
      return promise
    },
  }
  return { service, requests, settle, fail }
}

describe('useGoodsEdit auto-save', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('sends text typed during a save as a second request on the new revision, then reports saved', async () => {
    const { service, requests, settle } = controllableService()
    const onFailure = vi.fn()
    const { result } = renderHook(() => useGoodsEdit(service, 'shipment-1', '1', loadedItems, onFailure))
    const tick = (ms: number) => act(async () => void vi.advanceTimersByTime(ms))

    act(() => result.current.setField(item, 'description', 'A'))
    expect(result.current.status).toBe('unsaved')
    await tick(AUTOSAVE_DEBOUNCE_MS)
    expect(requests).toHaveLength(1)
    expect(requests[0]).toMatchObject({ expectedRevision: '1', items: [{ id: 'g1', description: 'A' }] })
    expect(result.current.status).toBe('saving')

    // Typing while the request is in flight: its own debounce fires but must not start a second request.
    act(() => result.current.setField(item, 'description', 'AB'))
    await tick(AUTOSAVE_DEBOUNCE_MS)
    expect(requests).toHaveLength(1)

    await act(async () => settle[0]('2'))
    expect(result.current.revision).toBe('2')
    expect(result.current.valueOf(item, 'description')).toBe('AB')
    expect(result.current.status).toBe('unsaved')

    await tick(AUTOSAVE_DEBOUNCE_MS)
    expect(requests).toHaveLength(2)
    expect(requests[1]).toMatchObject({ expectedRevision: '2', items: [{ id: 'g1', description: 'AB' }] })

    await act(async () => settle[1]('3'))
    expect(result.current.revision).toBe('3')
    expect(result.current.status).toBe('saved')
    expect(result.current.items[0].description).toBe('AB')
    expect(onFailure).not.toHaveBeenCalled()
  })

  it('keeps and saves a revert to the original value typed while a save is in flight', async () => {
    const { service, requests, settle } = controllableService()
    const onFailure = vi.fn()
    const { result } = renderHook(() => useGoodsEdit(service, 'shipment-1', '1', loadedItems, onFailure))
    const tick = (ms: number) => act(async () => void vi.advanceTimersByTime(ms))

    act(() => result.current.setField(item, 'description', 'A'))
    await tick(AUTOSAVE_DEBOUNCE_MS)
    expect(requests).toHaveLength(1)
    expect(requests[0]).toMatchObject({ expectedRevision: '1', items: [{ id: 'g1', description: 'A' }] })

    // User reverts back to the original value while saving 'A' is still in flight.
    act(() => result.current.setField(item, 'description', 'Áo thun'))
    expect(result.current.valueOf(item, 'description')).toBe('Áo thun')
    await tick(AUTOSAVE_DEBOUNCE_MS)
    expect(requests).toHaveLength(1)

    // Save 1 succeeds with 'A' at rev '2'; the reverted draft must stay visible and queue save 2.
    await act(async () => settle[0]('2'))
    expect(result.current.revision).toBe('2')
    expect(result.current.valueOf(result.current.items[0], 'description')).toBe('Áo thun')
    expect(result.current.status).toBe('unsaved')

    await tick(AUTOSAVE_DEBOUNCE_MS)
    expect(requests).toHaveLength(2)
    expect(requests[1]).toMatchObject({ expectedRevision: '2', items: [{ id: 'g1', description: 'Áo thun' }] })

    await act(async () => settle[1]('3'))
    expect(result.current.revision).toBe('3')
    expect(result.current.status).toBe('saved')
    expect(result.current.items[0].description).toBe('Áo thun')
    expect(onFailure).not.toHaveBeenCalled()
  })

  it('drops a reverted-to-original draft if the in-flight save fails instead of sending a no-op save', async () => {
    const { service, requests, fail } = controllableService()
    const onFailure = vi.fn()
    const { result } = renderHook(() => useGoodsEdit(service, 'shipment-1', '1', loadedItems, onFailure))
    const tick = (ms: number) => act(async () => void vi.advanceTimersByTime(ms))

    act(() => result.current.setField(item, 'description', 'A'))
    await tick(AUTOSAVE_DEBOUNCE_MS)
    expect(requests).toHaveLength(1)

    act(() => result.current.setField(item, 'description', 'Áo thun'))
    await act(async () => fail[0](new Error('network')))

    expect(result.current.status).toBe('idle')
    expect(result.current.hasUnsaved).toBe(false)
    expect(result.current.valueOf(result.current.items[0], 'description')).toBe('Áo thun')
    await tick(AUTOSAVE_DEBOUNCE_MS)
    expect(requests).toHaveLength(1)
  })
})
