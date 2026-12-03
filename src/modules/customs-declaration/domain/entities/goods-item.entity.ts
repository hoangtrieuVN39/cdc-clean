/** ENTITY: a goods row already committed to a declaration. */
export class GoodsItem {
  id: string
  position: number

  // string không null
  itemCode: string | null
  hsCode: string | null
  description: string | null

  constructor({
    id,
    position,
    itemCode,
    hsCode,
    description,
  }: Pick<GoodsItem, 'id' | 'position' | 'itemCode' | 'hsCode' | 'description'>) {
    this.id = id
    this.position = position
    this.itemCode = itemCode
    this.hsCode = hsCode
    this.description = description
  }
}
