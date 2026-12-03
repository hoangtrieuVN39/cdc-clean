/**
 * ENTITY: a customs declaration snapshot (tờ khai), as far as goods import needs it.
 * Goods rows are loaded separately (`listGoodsItems`); `revision` fences every mutation.
 */
export class CustomsDeclaration {
  id: string
  revision: string
  shipmentId: string

  constructor({ id, revision, shipmentId }: Pick<CustomsDeclaration, 'id' | 'revision' | 'shipmentId'>) {
    this.id = id
    this.revision = revision
    this.shipmentId = shipmentId
  }
}
