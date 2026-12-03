/**
 * DTOs: the parts of Platform's `shipment-customs` responses this module reads, already
 * type-checked by the parsers. Fields the module does not use are left out on purpose.
 */

/** `GET /api/v1/shipments/{shipmentId}/customs-declaration` (CustomsDeclarationResponseDto). */
export interface CustomsDeclarationDTO {
  readonly id: string
  readonly shipmentId: string
  readonly revision: string
}

/** One row of `GET .../goods` (CustomsGoodsItemResponseDto). Values live under `data`. */
export interface GoodsItemDTO {
  readonly id: string
  readonly position: number
  readonly data: GoodsItemDataDTO
}

export interface GoodsItemDataDTO {
  readonly itemCode: string | null
  readonly hsCode: string | null
  readonly description: string | null
}

/** `GET .../goods` (CustomsGoodsPageResponseDto). */
export interface GoodsItemPageDTO {
  readonly items: GoodsItemDTO[]
  readonly nextCursor: string | null
}

/** `PUT .../goods` response after editing rows. */
export interface UpdateGoodsItemsDTO {
  readonly revision: string
}
