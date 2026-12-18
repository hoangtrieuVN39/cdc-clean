// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import {
  CustomsDeclaration,
  CustomsDeclarationRevisionConflictError,
  GoodsItem,
  type CustomsDeclarationService,
  type GoodsImportResponse,
  type UpdateGoodsItemsRequest,
} from '@/modules/customs-declaration'
import { useGoodsEdit } from './use-goods-edit'

const item = new GoodsItem({ id: 'g1', position: 1, itemCode: 'AT-001', hsCode: '61091000', description: 'Áo thun' })
const other = new GoodsItem({ id: 'g2', position: 2, itemCode: 'QN-001', hsCode: '62034200', description: 'Quần' })

afterEach(() => vi.useRealTimers())

function setup() {
  const requests: UpdateGoodsItemsRequest[] = []
  const replies: PromiseWithResolvers<{ revision: string }>[] = []
  const service: Pick<CustomsDeclarationService, 'updateGoodsItems'> = {
    updateGoodsItems: (_shipmentId, request) => {
      requests.push(request)
      const reply = Promise.withResolvers<{ revision: string }>()
      replies.push(reply)
      return reply.promise
    },
  }
  const onFailure = vi.fn()
  const hook = renderHook(({ revision, items }) => useGoodsEdit(service, 's1', revision, items, onFailure), {
    initialProps: { revision: '1' as string | null, items: [item, other] },
  })
  const type = (row: GoodsItem, value: string) => act(() => hook.result.current.setField(row, 'description', value))
  const finish = (row: GoodsItem) => act(async () => hook.result.current.finishField(row, 'description'))
  const read = (revision: string | null, items: GoodsItem[]) => act(() => hook.rerender({ revision, items }))
  const answer = (index: number, revision: string) => act(async () => replies[index].resolve({ revision }))
  const fail = (index: number, error: unknown) => act(async () => replies[index].reject(error))
  return { requests, result: hook.result, type, finish, read, answer, fail, onFailure }
}

it('does not send a draft merely because typing paused; finishing the cell sends it', async () => {
  vi.useFakeTimers()
  const { type, requests, finish } = setup()
  type(item, 'A')
  await act(async () => vi.advanceTimersByTime(1500))
  expect(requests).toHaveLength(0)
  await finish(item)
  expect(requests).toEqual([{
    expectedRevision: '1',
    items: [{ id: 'g1', itemCode: 'AT-001', hsCode: '61091000', description: 'A' }],
  }])
})

it.each(['AB', 'Áo thun'])('keeps %s typed during a save and sends it with the ACK revision', async (next) => {
  const { type, requests, finish, read, answer, result } = setup()
  type(item, 'A')
  await finish(item)
  type(item, next)
  await finish(item)
  expect(requests).toHaveLength(1)

  await answer(0, '2')
  expect(requests[1]).toMatchObject({ expectedRevision: '2', items: [{ id: 'g1', description: next }] })
  read('1', [item, other])
  expect(result.current.valueOf(item, 'description')).toBe(next)
  await answer(1, '3')
  expect(result.current.valueOf(item, 'description')).toBe(next)
  expect(result.current.hasUnsaved).toBe(false)
})

it('sends a cell finished while the list is reloading after an earlier save', async () => {
  const { type, finish, read, answer, requests, result } = setup()
  type(item, 'A')
  await finish(item)
  read(null, [item, other])
  type(other, 'B')
  await finish(other)
  await answer(0, '2')
  expect(requests[1]).toMatchObject({ expectedRevision: '2', items: [{ id: 'g2', description: 'B' }] })
  await answer(1, '3')
  expect(result.current.hasUnsaved).toBe(false)
  expect(result.current.status).toBe('saved')
})

it('keeps another field acknowledged by this queue when the next cell is sent before the read catches up', async () => {
  const { type, finish, answer, requests, result } = setup()
  act(() => result.current.setField(item, 'hsCode', '12345678'))
  await act(async () => result.current.finishField(item, 'hsCode'))
  type(item, 'My description')
  await answer(0, '2')
  await finish(item)
  expect(requests[1]).toEqual({
    expectedRevision: '2',
    items: [{ id: 'g1', itemCode: 'AT-001', hsCode: '12345678', description: 'My description' }],
  })
  expect(result.current.valueOf(item, 'hsCode')).toBe('12345678')
})

it('does not send a newer unfinished draft when an earlier write finishes', async () => {
  const { type, requests, finish, answer, result } = setup()
  type(item, 'A')
  await finish(item)
  type(item, 'AB')
  await answer(0, '2')
  expect(result.current.valueOf(item, 'description')).toBe('AB')
  expect(result.current.hasUnsaved).toBe(true)
  expect(requests).toHaveLength(1)
})

it('skips the request when the finished value already is the acknowledged one', async () => {
  const { type, finish, answer, requests, result } = setup()
  type(other, 'Holds the queue')
  await finish(other)
  type(item, 'A')
  await finish(item)
  type(item, 'B')
  type(item, 'A')
  await finish(item)
  await answer(0, '2')
  await answer(1, '3')
  expect(requests).toHaveLength(2)
  expect(result.current.valueOf(item, 'description')).toBe('A')
  expect(result.current.hasUnsaved).toBe(false)
})

it.each([new CustomsDeclarationRevisionConflictError(), new Error('timeout')])(
  'keeps both drafts after %s, skips the queued write, and retries it on the next finish with the reloaded revision',
  async (error) => {
    const { type, requests, finish, read, fail, answer, result, onFailure } = setup()
    type(item, 'A')
    await finish(item)
    type(other, 'B')
    await finish(other)
    await fail(0, error)
    expect(requests).toHaveLength(1)
    expect(onFailure).toHaveBeenCalledTimes(1)
    expect(result.current.status).toBe('failed')
    expect(result.current.valueOf(item, 'description')).toBe('A')
    expect(result.current.valueOf(other, 'description')).toBe('B')

    read('5', [item, other])
    await finish(other)
    expect(requests[1]).toMatchObject({ expectedRevision: '5', items: [{ id: 'g2', description: 'B' }] })
    await answer(1, '6')
    expect(result.current.valueOf(other, 'description')).toBe('B')
    expect(result.current.hasUnsaved).toBe(true)
  },
)

it('keeps a draft for a row that is no longer loaded without sending it', async () => {
  const { type, finish, requests, read, result } = setup()
  type(item, 'A')
  read('2', [other])
  await finish(item)
  expect(requests).toHaveLength(0)
  expect(result.current.valueOf(item, 'description')).toBe('A')
  expect(result.current.missingDrafts.has('g1')).toBe(true)
  expect(result.current.hasUnsaved).toBe(true)
})

it('shows the rows of someone else\'s revision instead of a late overlay of its own ACK', async () => {
  const { type, finish, read, answer, result } = setup()
  type(item, 'draft')
  await finish(item)
  const atR3 = new GoodsItem({ ...item, description: 'server R3' })
  read('3', [atR3, other])
  await answer(0, '2')
  expect(result.current.valueOf(atR3, 'description')).toBe('server R3')
  expect(result.current.hasUnsaved).toBe(false)
})

it('does not toast for a failed save of a discarded draft', async () => {
  const { type, finish, fail, result, onFailure } = setup()
  type(item, 'A')
  await finish(item)
  act(() => result.current.discardDraft('g1'))
  await fail(0, new CustomsDeclarationRevisionConflictError())
  expect(onFailure).not.toHaveBeenCalled()
  expect(result.current.hasUnsaved).toBe(false)
})

it('runs an import in the same queue with the revision of the previous ACK', async () => {
  const { type, finish, answer, result } = setup()
  type(item, 'A')
  await finish(item)
  const run = vi.fn(async (revision: string): Promise<GoodsImportResponse> => ({
    customsDeclaration: new CustomsDeclaration({ id: 'd1', shipmentId: 's1', revision: `${revision}+import` }),
    added: 1,
  } as GoodsImportResponse))
  let imported: Promise<GoodsImportResponse> | undefined
  act(() => { imported = result.current.enqueueImport(new AbortController().signal, run) })
  expect(run).not.toHaveBeenCalled()
  await answer(0, '2')
  await act(async () => { await imported })
  expect(run).toHaveBeenCalledWith('2', expect.any(AbortSignal))
})
