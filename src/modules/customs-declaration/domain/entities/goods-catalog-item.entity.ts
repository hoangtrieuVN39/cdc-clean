/** ENTITY: a row of the customer's goods catalogue, the source list for importing goods. */
export class GoodsCatalogItem {
  id: string
  name: string
  itemCode: string | null
  hsCode: string | null
  originCountryCode: string | null
  unit1Code: string | null
  unit2Code: string | null
  importTariffCode: string | null
  vatTariffCode: string | null
  inDeclaration: boolean

  constructor({
    id,
    name,
    itemCode,
    hsCode,
    originCountryCode,
    unit1Code,
    unit2Code,
    importTariffCode,
    vatTariffCode,
    inDeclaration,
  }: Pick<GoodsCatalogItem,
    | 'id'
    | 'name'
    | 'itemCode'
    | 'hsCode'
    | 'originCountryCode'
    | 'unit1Code'
    | 'unit2Code'
    | 'importTariffCode'
    | 'vatTariffCode'
    | 'inDeclaration'
  >) {
    this.id = id
    this.name = name
    this.itemCode = itemCode
    this.hsCode = hsCode
    this.originCountryCode = originCountryCode
    this.unit1Code = unit1Code
    this.unit2Code = unit2Code
    this.importTariffCode = importTariffCode
    this.vatTariffCode = vatTariffCode
    this.inDeclaration = inDeclaration
  }

  /** Search matches "Mã hàng" (`itemCode`) or "Mô tả hàng hóa" (`name`), ignoring case and outer spaces. */
  matches(keyword: string): boolean {
    const needle = keyword.trim().toLowerCase()
    if (!needle) return true
    return this.name.toLowerCase().includes(needle) || (this.itemCode ?? '').toLowerCase().includes(needle)
  }

  
}
