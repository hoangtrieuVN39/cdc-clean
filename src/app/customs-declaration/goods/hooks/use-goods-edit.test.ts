// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { GoodsItem, type CustomsDeclarationService, type UpdateGoodsItemsRequest } from '@/modules/customs-declaration'

import { AUTOSAVE_DEBOUNCE_MS, useGoodsEdit } from './use-goods-edit'

const item = new GoodsItem({ id: 'g1', position: 1, itemCode: 'AT-001', hsCode: '61091000', description: 'Áo thun' })

interface Loaded {
  revision: string | null
  items: readonly GoodsItem[]
}

/**
 * A service backed by a stand-in for the query cache, the way the real one behaves: a save answers
 * first, and the hook sees the saved revision and rows a tick later. Requests stay open until the test
 * settles them.
 */
function setup() {
  const requests: UpdateGoodsItemsRequest[] = []
  const answer: Array<(revision: string) => void> = []
  const fail: Array<(error: unknown) => void> = []
  let loaded: Loaded = { revision: '1', items: [item] }
  let written: Loaded = loaded

  const service: Pick<CustomsDeclarationService, 'updateGoodsItems'> = {
    updateGoodsItems: (_shipmentId: string, request: UpdateGoodsItemsRequest) => {
      requests.push(request)
      const { promise, resolve, reject } = Promise.withResolvers<{ revision: string }>()
      answer.push((revision) => {
        const updates = new Map(request.items.map((row) => [row.id, row]))
        written = {
          revision,
          items: written.items.map((row) => {
            const update = updates.get(row.id)
            return update ? new GoodsItem({ ...update, position: row.position }) : row
          }),
        }
        resolve({ revision })
      })
      fail.push(reject)
      return promise
    },
  }

  const onFailure = vi.fn()
  const hook = renderHook((props: Loaded) => useGoodsEdit(service, 'shipment-1', props.revision, props.items, onFailure), {
    initialProps: loaded,
  })
  const tick = (ms: number) => act(async () => void vi.advanceTimersByTime(ms))
  /** The cache tells the screen about the write. */
  const syncCache = () => act(() => hook.rerender((loaded = written)))
  /** Only one of the two reads reaches the screen: declaration and goods load independently. */
  const syncPart = (part: keyof Loaded) => act(() => hook.rerender((loaded = { ...loaded, [part]: written[part] })))
  /** Platform answers request `index`, and the cache then reaches the screen. */
  const settle = async (index: number, revision: string) => {
    await act(async () => answer[index](revision))
    syncCache()
  }
  /** Someone else's change reaches the screen (import, reload, conflict). */
  const loadFromServer = (next: Loaded) => act(() => hook.rerender((loaded = written = next)))
  const current = () => loaded

  return { result: hook.result, requests, fail, onFailure, tick, settle, syncCache, syncPart, loadFromServer, current, answer }
}

describe('useGoodsEdit auto-save', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('sends text typed during a save as a second request on the new revision, then reports saved', async () => {
    const { result, requests, onFailure, tick, settle, current } = setup()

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

    await settle(0, '2')
    expect(result.current.valueOf(current().items[0], 'description')).toBe('AB')
    expect(result.current.status).toBe('unsaved')

    await tick(AUTOSAVE_DEBOUNCE_MS)
    expect(requests).toHaveLength(2)
    expect(requests[1]).toMatchObject({ expectedRevision: '2', items: [{ id: 'g1', description: 'AB' }] })

    await settle(1, '3')
    expect(result.current.status).toBe('saved')
    expect(result.current.hasUnsaved).toBe(false)
    expect(result.current.valueOf(current().items[0], 'description')).toBe('AB')
    expect(onFailure).not.toHaveBeenCalled()
  })

  it('keeps and saves a revert to the original value typed while a save is in flight', async () => {
    const { result, requests, onFailure, tick, settle, current } = setup()

    act(() => result.current.setField(item, 'description', 'A'))
    await tick(AUTOSAVE_DEBOUNCE_MS)
    expect(requests).toHaveLength(1)

    // User reverts back to the original value while saving 'A' is still in flight.
    act(() => result.current.setField(item, 'description', 'Áo thun'))
    expect(result.current.valueOf(item, 'description')).toBe('Áo thun')
    await tick(AUTOSAVE_DEBOUNCE_MS)
    expect(requests).toHaveLength(1)

    // Save 1 succeeds with 'A' at rev '2'; the reverted draft must stay visible and queue save 2.
    await settle(0, '2')
    expect(result.current.valueOf(current().items[0], 'description')).toBe('Áo thun')
    expect(result.current.status).toBe('unsaved')

    await tick(AUTOSAVE_DEBOUNCE_MS)
    expect(requests).toHaveLength(2)
    expect(requests[1]).toMatchObject({ expectedRevision: '2', items: [{ id: 'g1', description: 'Áo thun' }] })

    await settle(1, '3')
    expect(result.current.status).toBe('saved')
    expect(current().items[0].description).toBe('Áo thun')
    expect(onFailure).not.toHaveBeenCalled()
  })

  it('drops a reverted-to-original draft if the in-flight save fails instead of sending a no-op save', async () => {
    const { result, requests, fail, tick, current } = setup()

    act(() => result.current.setField(item, 'description', 'A'))
    await tick(AUTOSAVE_DEBOUNCE_MS)
    expect(requests).toHaveLength(1)

    act(() => result.current.setField(item, 'description', 'Áo thun'))
    await act(async () => fail[0](new Error('network')))

    expect(result.current.status).toBe('idle')
    expect(result.current.hasUnsaved).toBe(false)
    expect(result.current.valueOf(current().items[0], 'description')).toBe('Áo thun')
    await tick(AUTOSAVE_DEBOUNCE_MS)
    expect(requests).toHaveLength(1)
  })

  it('keeps showing the typed text and sends nothing until the cache shows the save', async () => {
    const { result, requests, answer, tick, syncCache, current } = setup()

    act(() => result.current.setField(item, 'description', 'A'))
    await tick(AUTOSAVE_DEBOUNCE_MS)
    await act(async () => answer[0]('2'))

    // Platform answered but the screen still has the old rows: no flash of the old value, no resend on blur.
    expect(result.current.valueOf(current().items[0], 'description')).toBe('A')
    act(() => result.current.flush())
    await tick(AUTOSAVE_DEBOUNCE_MS)
    expect(requests).toHaveLength(1)

    syncCache()
    expect(result.current.valueOf(current().items[0], 'description')).toBe('A')
    expect(result.current.status).toBe('saved')
    await tick(AUTOSAVE_DEBOUNCE_MS)
    expect(requests).toHaveLength(1)
  })

  it.each(['revision', 'items'] as const)('keeps a revert when %s reaches the screen before the other read', async (first) => {
    const { result, requests, answer, tick, syncPart, current } = setup()
    act(() => result.current.setField(item, 'description', 'A'))
    await tick(AUTOSAVE_DEBOUNCE_MS)
    act(() => result.current.setField(item, 'description', 'Áo thun'))
    await act(async () => answer[0]('2'))

    syncPart(first)
    expect(result.current.valueOf(current().items[0], 'description')).toBe('Áo thun')
    syncPart(first === 'revision' ? 'items' : 'revision')
    await tick(AUTOSAVE_DEBOUNCE_MS)
    expect(requests).toHaveLength(2)
    expect(requests[1]).toMatchObject({ expectedRevision: '2', items: [{ id: 'g1', description: 'Áo thun' }] })
    expect(result.current.valueOf(current().items[0], 'description')).toBe('Áo thun')
  })

  it('drops the drafts when the declaration changes from elsewhere', async () => {
    const { result, requests, tick, loadFromServer } = setup()

    act(() => result.current.setField(item, 'description', 'A'))
    const imported = new GoodsItem({ id: 'g2', position: 2, itemCode: 'QJ-002', hsCode: '62034200', description: 'Quần jean' })
    loadFromServer({ revision: '5', items: [item, imported] })

    expect(result.current.valueOf(item, 'description')).toBe('Áo thun')
    expect(result.current.hasUnsaved).toBe(false)
    await tick(AUTOSAVE_DEBOUNCE_MS)
    expect(requests).toHaveLength(0)
  })
})
