// @vitest-environment jsdom
import { renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'

import { useGoods } from '../hooks/use-goods'
import { useCatalog } from './goods-catalog-import/hooks/use-catalog'

it('names the missing goods provider when a cell reads outside its section', () => {
  expect(() => renderHook(() => useGoods())).toThrow(/useGoods.*GoodsContext.Provider/)
})

it('names the missing catalog provider when a checkbox reads outside its dialog', () => {
  expect(() => renderHook(() => useCatalog())).toThrow(/useCatalog.*CatalogContext.Provider/)
})
