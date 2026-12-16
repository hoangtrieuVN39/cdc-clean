// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import {
  CustomsDeclarationRevisionConflictError,
  GoodsItem,
  type CustomsDeclarationService,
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
  const hook = renderHook(({ revision, items, writable }) =>
    useGoodsEdit(service, 's1', revision, items, onFailure, writable ? revision : null), {
    initialProps: { revision: '1', items: [item, other], writable: true },
  })
  const type = (row: GoodsItem, value: string) => act(() => hook.result.current.setField(row, 'description', value))
  const finish = (row: GoodsItem) => act(() => hook.result.current.finishField(row, 'description'))
  const read = (revision: string, items: GoodsItem[], writable = true) =>
    act(() => hook.rerender({ revision, items, writable }))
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
  finish(item)
  expect(requests).toHaveLength(1)
  expect(requests[0]).toMatchObject({ expectedRevision: '1', items: [{ id: 'g1', description: 'A' }] })
})

it.each(['AB', 'Áo thun'])('keeps %s typed during a save and queues it on the confirmed revision', async (next) => {
  const { type, requests, finish, read, answer, result } = setup()
  type(item, 'A')
  finish(item)
  type(item, next)
  finish(item)
  expect(requests).toHaveLength(1)

  // The repository may resolve before either independent read updates the screen.
  await answer(0, '2')
  expect(requests[1]).toMatchObject({ expectedRevision: '2', items: [{ id: 'g1', description: next }] })
  read('1', [item, other])
  expect(result.current.valueOf(item, 'description')).toBe(next)
  await answer(1, '3')
  expect(result.current.valueOf(item, 'description')).toBe(next)
  expect(result.current.hasUnsaved).toBe(false)
})

it('saves a revert even when the first edit of that cell is queued, not yet sent', async () => {
  const { type, finish, answer, requests, result } = setup()
  type(other, 'This holds the queue')
  finish(other)
  type(item, 'A')
  finish(item)
  type(item, 'Áo thun')
  finish(item)

  await answer(0, '2')
  expect(requests[1]).toMatchObject({ expectedRevision: '2', items: [{ id: 'g1', description: 'A' }] })
  expect(result.current.valueOf(item, 'description')).toBe('Áo thun')
  await answer(1, '3')
  expect(requests[2]).toMatchObject({ expectedRevision: '3', items: [{ id: 'g1', description: 'Áo thun' }] })
  await answer(2, '4')
})

it('keeps another field acknowledged by this queue when an older draft finishes after the fresh read', async () => {
  const { type, finish, answer, read, requests, result } = setup()
  act(() => result.current.setField(item, 'hsCode', '12345678'))
  act(() => result.current.finishField(item, 'hsCode'))
  type(item, 'My description')
  await answer(0, '2')
  const refreshed = new GoodsItem({ ...item, hsCode: '12345678' })
  read('2', [refreshed, other])
  finish(refreshed)
  expect(requests[1]).toMatchObject({
    expectedRevision: '2',
    items: [{ id: 'g1', hsCode: '12345678', description: 'My description' }],
  })
})

it('does not send a newer uncommitted draft when an earlier write finishes', async () => {
  const { type, requests, finish, answer, result } = setup()
  type(item, 'A')
  finish(item)
  type(item, 'AB')
  await answer(0, '2')
  expect(result.current.valueOf(item, 'description')).toBe('AB')
  expect(result.current.hasUnsaved).toBe(true)
  expect(requests).toHaveLength(1)
})

it.each(['ack', '409', 'timeout'])('keeps a newer unsent revert while an earlier revert settles with %s', async (outcome) => {
  const { type, finish, answer, fail, result, requests } = setup()
  type(item, 'A')
  finish(item)
  type(item, 'Áo thun')
  finish(item)
  type(item, 'B')
  type(item, 'Áo thun')
  await answer(0, '2')
  expect(requests[1]).toMatchObject({ expectedRevision: '2', items: [{ description: 'Áo thun' }] })
  if (outcome === 'ack') await answer(1, '3')
  else await fail(1, outcome === '409' ? new CustomsDeclarationRevisionConflictError() : new Error('timeout'))
  expect(result.current.valueOf(item, 'description')).toBe('Áo thun')
  expect(result.current.hasUnsaved).toBe(true)
  expect(requests).toHaveLength(2)
})

it.each(['ack', '409', 'timeout'])('keeps the latest A in A→B→A after a late %s for the first A', async (outcome) => {
  const { type, finish, answer, fail, result, requests } = setup()
  type(item, 'A')
  finish(item)
  type(item, 'B')
  type(item, 'A')
  if (outcome === 'ack') await answer(0, '2')
  else await fail(0, outcome === '409' ? new CustomsDeclarationRevisionConflictError() : new Error('timeout'))
  expect(result.current.valueOf(item, 'description')).toBe('A')
  expect(result.current.hasUnsaved).toBe(true)
  expect(requests).toHaveLength(1)
})

it.each([new CustomsDeclarationRevisionConflictError(), new Error('timeout')])(
  'keeps both drafts and blocks rebasing an older queued write after %s', async (error) => {
    const { type, requests, finish, read, fail, result, onFailure } = setup()
    type(item, 'A')
    finish(item)
    type(other, 'B')
    finish(other)
    await fail(0, error)
    read('2', [other])
    finish(other)
    expect(requests).toHaveLength(1)
    expect(result.current.valueOf(item, 'description')).toBe('A')
    expect(result.current.valueOf(other, 'description')).toBe('B')
    expect(result.current.hasUnsaved).toBe(true)
    expect(onFailure).toHaveBeenCalled()
  },
)

it('keeps a cleared cell as a draft after a failed save, until the user restores the loaded value', async () => {
  const { type, finish, fail, requests, result } = setup()
  type(item, 'Submitted edit')
  finish(item)
  await fail(0, new CustomsDeclarationRevisionConflictError())

  type(item, '')
  expect(result.current.valueOf(item, 'description')).toBe('')
  expect(result.current.hasUnsaved).toBe(true)
  finish(item)
  expect(requests).toHaveLength(1)

  type(item, 'Áo thun')
  finish(item)
  expect(result.current.valueOf(item, 'description')).toBe('Áo thun')
  expect(result.current.hasUnsaved).toBe(false)
  expect(requests).toHaveLength(1)
})

it('keeps a queued draft unsent during a reload, then allows explicit retry after the same lineage re-pairs', async () => {
  const { type, finish, read, answer, requests, result, onFailure } = setup()
  type(item, 'Hold the queue')
  finish(item)
  type(other, 'Second draft')
  finish(other)
  read('1', [item, other], false)
  await answer(0, '2')
  expect(requests).toHaveLength(1)
  read('2', [item, other])
  expect(result.current.valueOf(other, 'description')).toBe('Second draft')
  expect(requests).toHaveLength(1)
  expect(onFailure).not.toHaveBeenCalled()
  finish(other)
  expect(requests[1]).toMatchObject({ expectedRevision: '2', items: [{ id: 'g2', description: 'Second draft' }] })
  await answer(1, '3')
  expect(result.current.hasUnsaved).toBe(false)
})

it.each(['1', '2'])('keeps typing during temporary unpaired reads and retries only on the original revision (%s)', async (pairedRevision) => {
  const { type, finish, read, requests, result, onFailure, answer } = setup()
  read('1', [item, other], false)
  type(item, 'Draft during loadMore')
  finish(item)
  expect(requests).toHaveLength(0)
  expect(onFailure).not.toHaveBeenCalled()
  expect(result.current.status).toBe('unsaved')
  read(pairedRevision, [item, other])
  expect(requests).toHaveLength(0)
  await act(async () => finish(item))
  if (pairedRevision === '1') {
    expect(requests[0]).toMatchObject({ expectedRevision: '1', items: [{ id: 'g1', description: 'Draft during loadMore' }] })
    await answer(0, '2')
    expect(result.current.hasUnsaved).toBe(false)
  } else {
    expect(requests).toHaveLength(0)
    expect(result.current.hasUnsaved).toBe(true)
    expect(onFailure).toHaveBeenCalledWith(expect.objectContaining({ status: 'conflict' }))
  }
})

it('does not rebase a draft when a newer revision arrives while the user is still typing', async () => {
  const { type, read, finish, result, requests } = setup()
  type(item, 'A')
  read('2', [new GoodsItem({ ...item, description: 'Server' }), other])
  type(item, 'AB')
  await act(async () => finish(item))
  expect(requests).toHaveLength(0)
  expect(result.current.valueOf(item, 'description')).toBe('AB')
  expect(result.current.status).toBe('failed')
})

it('keeps a draft for a deleted row without sending an update based on a new read', () => {
  const { type, finish, requests, read, result } = setup()
  type(item, 'A')
  read('2', [other])
  finish(item)
  expect(requests).toHaveLength(0)
  expect(result.current.valueOf(item, 'description')).toBe('A')
  expect(result.current.hasUnsaved).toBe(true)
})
it('keeps the draft bound to its failed session across R1→R2→null→R2 reads', async () => {
  const { type, finish, requests, read, fail, result } = setup()
  type(item, 'draft')
  finish(item)
  await fail(0, new Error('session failed'))
  read('2', [item, other])
  read('2', [item, other], false)
  read('2', [item, other])
  expect(requests).toHaveLength(1)
  expect(result.current.valueOf(item, 'description')).toBe('draft')
  expect(result.current.hasUnsaved).toBe(true)
})

it('uses the last paired R2 for a new cell typed while R2 briefly loses write proof', async () => {
  const { type, finish, requests, read, answer, result } = setup()
  type(item, 'Unsubmitted R1 draft')
  const rowAtR2 = new GoodsItem({ ...other, hsCode: '62034201' })
  read('2', [item, rowAtR2])
  read('2', [item, rowAtR2], false)

  type(rowAtR2, 'New R2 draft')
  finish(rowAtR2)
  expect(requests).toHaveLength(0)

  read('2', [item, rowAtR2])
  finish(rowAtR2)
  expect(requests).toEqual([{
    expectedRevision: '2',
    items: [{ id: 'g2', itemCode: 'QN-001', hsCode: '62034201', description: 'New R2 draft' }],
  }])
  await answer(0, '3')
  expect(result.current.valueOf(item, 'description')).toBe('Unsubmitted R1 draft')
})

it('keeps a deliberate revert to the confirmed A value while the R2 rows are unavailable', async () => {
  const { type, finish, read, answer, result, requests } = setup()
  type(item, 'A')
  finish(item)
  await answer(0, '2')
  read('2', [item, other], false)
  type(item, item.description ?? '')
  expect(result.current.valueOf(item, 'description')).toBe(item.description ?? '')
  expect(result.current.hasUnsaved).toBe(true)
  expect(requests).toHaveLength(1)
})

it('keeps a draft and does not report saved when R3 is observed before its rows pair', async () => {
  const { type, finish, requests, read, answer, result } = setup()
  type(item, 'draft')
  finish(item)
  read('3', [new GoodsItem({ ...item, description: 'server R3' }), other], false)
  await answer(0, '2')
  expect(result.current.valueOf(item, 'description')).toBe('draft')
  expect(result.current.hasUnsaved).toBe(true)
  expect(result.current.status).not.toBe('saved')
  expect(requests).toHaveLength(1)
})

it('saves a new draft under paired R3 after rejecting an older R2 ACK', async () => {
  const { type, finish, requests, read, answer, result } = setup()
  type(item, 'draft')
  finish(item)
  read('3', [new GoodsItem({ ...item, description: 'server R3' }), other])
  await answer(0, '2')
  expect(result.current.hasUnsaved).toBe(true)
  finish(new GoodsItem({ ...item, description: 'server R3' }))
  expect(requests[1]).toMatchObject({ expectedRevision: '3' })
  await answer(1, '4')
  expect(result.current.hasUnsaved).toBe(false)
})
it('does not let a delayed R2 ACK overwrite a newer observed R3 read', async () => {
  const { type, finish, requests, read, answer, result } = setup()
  type(item, 'draft')
  finish(item)
  read('3', [new GoodsItem({ ...item, description: 'server R3' }), other])
  expect(requests[0]).toMatchObject({ expectedRevision: '1' })
  await answer(0, '2')
  expect(result.current.valueOf(item, 'description')).toBe('draft')
  expect(result.current.hasUnsaved).toBe(true)
})
