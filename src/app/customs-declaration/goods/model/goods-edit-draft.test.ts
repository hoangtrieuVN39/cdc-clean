import { describe, expect, it } from 'vitest'

import { GoodsItem } from '@/modules/customs-declaration'

import {
  EMPTY_DRAFTS,
  changedItems,
  draftValue,
  hasInvalidDraft,
  pruneUnchangedDrafts,
  sendableInputs,
  setDraftField,
  toUpdateInputs,
} from './goods-edit-draft'

const first = new GoodsItem({ id: 'g1', position: 1, itemCode: 'AT-001', hsCode: '61091000', description: 'Áo thun' })
const second = new GoodsItem({ id: 'g2', position: 2, itemCode: null, hsCode: null, description: null })
const items = [first, second]

describe('goods edit draft', () => {
  it('shows the typed text over the saved value', () => {
    const drafts = setDraftField(EMPTY_DRAFTS, first, 'itemCode', 'AT-002')
    expect(draftValue(drafts, first, 'itemCode')).toBe('AT-002')
    expect(draftValue(drafts, first, 'hsCode')).toBe('61091000')
  })

  it('stops counting a row as changed once the saved value is typed back', () => {
    const edited = setDraftField(EMPTY_DRAFTS, first, 'itemCode', 'AT-002')
    const restored = setDraftField(edited, first, 'itemCode', 'AT-001')
    expect(changedItems(items, restored)).toEqual([])
    expect(setDraftField(EMPTY_DRAFTS, second, 'itemCode', '  ').size).toBe(0)
  })

  it('sends whole normalized rows for changed items only', () => {
    const drafts = setDraftField(setDraftField(EMPTY_DRAFTS, first, 'description', '  Áo mới '), second, 'hsCode', '610910')
    expect(toUpdateInputs(items, drafts)).toEqual([
      { id: 'g1', itemCode: 'AT-001', hsCode: '61091000', description: 'Áo mới' },
      { id: 'g2', itemCode: null, hsCode: '610910', description: null },
    ])
  })

  it('flags a non-numeric HS code', () => {
    expect(hasInvalidDraft(items, setDraftField(EMPTY_DRAFTS, first, 'hsCode', 'abc'))).toBe(true)
    expect(hasInvalidDraft(items, setDraftField(EMPTY_DRAFTS, first, 'hsCode', '61091099'))).toBe(false)
  })

  it('auto-saves valid rows and holds back a row with an invalid HS code', () => {
    const drafts = setDraftField(setDraftField(EMPTY_DRAFTS, first, 'description', 'Mới'), second, 'hsCode', 'abc')
    expect(sendableInputs(items, drafts).map((row) => row.id)).toEqual(['g1'])
  })

  it('keeps text typed while a save was in flight and drops what the saved rows now hold', () => {
    const saved = [new GoodsItem({ id: 'g1', position: 1, itemCode: 'AT-001', hsCode: '61091000', description: 'Mới' }), second]
    const typedLater = setDraftField(setDraftField(EMPTY_DRAFTS, first, 'description', 'Mới hơn'), first, 'itemCode', 'AT-9')
    expect(pruneUnchangedDrafts(typedLater, saved).get('g1')).toEqual({ description: 'Mới hơn', itemCode: 'AT-9' })
    expect(pruneUnchangedDrafts(setDraftField(EMPTY_DRAFTS, first, 'description', 'Mới'), saved).size).toBe(0)
  })

  it('keeps reverting to the original value while a different value is in flight', () => {
    const inFlight = new Map([['g1', { id: 'g1', itemCode: 'AT-001', hsCode: '61091000', description: 'Mới' }]])
    const edited = setDraftField(EMPTY_DRAFTS, first, 'description', 'Mới', inFlight)
    const reverted = setDraftField(edited, first, 'description', 'Áo thun', inFlight)
    expect(reverted.get('g1')).toEqual({ description: 'Áo thun' })
    const saved = [new GoodsItem({ id: 'g1', position: 1, itemCode: 'AT-001', hsCode: '61091000', description: 'Mới' })]
    expect(pruneUnchangedDrafts(reverted, saved).get('g1')).toEqual({ description: 'Áo thun' })
    expect(pruneUnchangedDrafts(reverted, items).size).toBe(0)
  })
})
