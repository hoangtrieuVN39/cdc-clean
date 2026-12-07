/**
 * What changed for one shipment. A screen re-runs the matching read when it hears one:
 * - `DECLARATION_UPDATED`: read the declaration again.
 * - `GOODS_ITEMS_UPDATED`: the loaded goods pages were patched in place; read them again.
 * - `GOODS_ITEMS_INVALIDATED`: the goods list may have changed shape (import, conflict, a write that may
 *   have been applied); load it again from the first page.
 * - `CATALOG_INVALIDATED`: the catalogue's "already in the declaration" marks may have moved; load it
 *   again from the first page.
 */
export type CustomsDeclarationEvent =
  | 'DECLARATION_UPDATED'
  | 'GOODS_ITEMS_UPDATED'
  | 'GOODS_ITEMS_INVALIDATED'
  | 'CATALOG_INVALIDATED'

export type CustomsDeclarationEventListener = (event: CustomsDeclarationEvent) => void

/** Tells subscribers what changed for a shipment; returns the unsubscribe function. */
export interface CustomsDeclarationEventSource {
  subscribe(shipmentId: string, listener: CustomsDeclarationEventListener): () => void
}
