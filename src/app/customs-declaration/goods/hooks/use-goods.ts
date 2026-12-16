import { createContext, useContext } from 'react'

import type { GoodsEditState } from './use-goods-edit'
import type { GoodsItemsState } from './use-goods-items'

/** What the goods rows, their cells and the save status read from the nearest `GoodsSection`. */
export interface GoodsContextValue extends Omit<GoodsItemsState, 'declaration' | 'writeRevision'>,
  Omit<GoodsEditState, 'missingDrafts' | 'discardDraft'> {
  /** Revision proved against the loaded pages, or null while writes are blocked. */
  revision: string | null
}

export const GoodsContext = createContext<GoodsContextValue | null>(null)

/** The goods state of the surrounding `GoodsSection`. */
export function useGoods(): GoodsContextValue {
  const value = useContext(GoodsContext)
  if (value === null) throw new Error('useGoods must be used within GoodsContext.Provider (rendered by GoodsSection)')
  return value
}
