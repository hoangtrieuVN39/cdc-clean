import { createContext, useContext } from 'react'

import type { GoodsCatalogImportState } from '../../../hooks/use-goods-catalog-import'

/** What the catalogue dialog's controls read from the nearest `GoodsCatalogImportDialog`. */
export type CatalogContextValue = GoodsCatalogImportState

export const CatalogContext = createContext<CatalogContextValue | null>(null)

/** The catalogue import state of the surrounding `GoodsCatalogImportDialog`. */
export function useCatalog(): CatalogContextValue {
  const value = useContext(CatalogContext)
  if (value === null) throw new Error('useCatalog must be used within CatalogContext.Provider (rendered by GoodsCatalogImportDialog)')
  return value
}
