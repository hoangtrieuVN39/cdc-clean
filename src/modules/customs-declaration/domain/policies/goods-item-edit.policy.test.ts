import { describe, expect, it } from 'vitest'

import { isValidGoodsItemEditValue, normalizeGoodsItemEditValue } from './goods-item-edit.policy'

describe('goods item edit policy', () => {
  it('trims input and treats blank as no value', () => {
    expect(normalizeGoodsItemEditValue('  AT-001 ')).toBe('AT-001')
    expect(normalizeGoodsItemEditValue('   ')).toBeNull()
  })

  it.each([
    ['', true],
    ['61091000', true],
    [' 610910 ', true],
    ['6109', false],
    ['6109 1000', false],
    ['61091000A', false],
  ])('validates hs code %j -> %s', (value, valid) => {
    expect(isValidGoodsItemEditValue('hsCode', value)).toBe(valid)
  })

  it('does not constrain item code or description', () => {
    expect(isValidGoodsItemEditValue('itemCode', 'bất kỳ')).toBe(true)
    expect(isValidGoodsItemEditValue('description', '123')).toBe(true)
  })
})
