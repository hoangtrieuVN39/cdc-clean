/**
 * DTOs: the parts of Platform's `shipment-customs` responses this module reads, already
 * type-checked by the parsers. Fields the module does not use are left out on purpose.
 */

/** The part of `GET .../customs-declaration` and of the `PUT .../goods` answer this module reads. */
export interface RevisionDTO {
  readonly revision: string
}

/** One row of `GET .../goods` (CustomsGoodsItemResponseDto). Values live under `data`. */
export interface GoodsItemDTO {
  readonly id: string
  readonly position: number
  readonly data: GoodsItemDataDTO
}

interface GoodsItemDataDTO {
  readonly itemCode: string | null
  readonly hsCode: string | null
  readonly description: string | null
}

/** `GET .../goods` (CustomsGoodsPageResponseDto). */
export interface GoodsItemPageDTO {
  readonly items: GoodsItemDTO[]
  readonly nextCursor: string | null
}
