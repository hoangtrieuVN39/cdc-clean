import type {
  CustomsDeclarationEventListener,
  CustomsDeclarationRepository,
  GoodsCatalogPage,
  GoodsCatalogPageRequest,
  GoodsCatalogRepository,
  GoodsCatalogSkippedDuplicate,
  GoodsImportRequest,
  GoodsImportResponse,
  GoodsItemPage,
  GoodsItemPageRequest,
  UpdateGoodsItemsRequest,
  UpdateGoodsItemsResponse,
} from '../../application'
import {
  CustomsDeclaration,
  CustomsDeclarationGoodsLimitExceededError,
  CustomsDeclarationRevisionConflictError,
  GoodsCatalogItem,
  GoodsItem,
} from '../../domain'
import type { CustomsDeclarationCache } from '../cache/customs-declaration.cache'

const DEFAULT_PAGE_SIZE = 50
const MAX_GOODS_ITEMS = 200

interface CatalogSeed {
  id: string
  name: string
  itemCode: string
  hsCode: string
}

interface ShipmentState {
  revision: number
  goodsItems: GoodsItem[]
}

const CATALOG_SEED: CatalogSeed[] = [
  { id: 'cat-1', name: 'Áo thun cotton', itemCode: 'AT-001', hsCode: '61091000' },
  { id: 'cat-2', name: 'Quần jean nam', itemCode: 'QJ-002', hsCode: '62034200' },
  { id: 'cat-3', name: 'Giày thể thao', itemCode: 'GT-003', hsCode: '64041100' },
  { id: 'cat-4', name: 'Túi xách da', itemCode: 'TX-004', hsCode: '42022100' },
  { id: 'cat-5', name: 'Mũ lưỡi trai', itemCode: 'ML-005', hsCode: '65050090' },
  // Enough rows to page through (DEFAULT_PAGE_SIZE) in the dialog, and in the goods table once imported.
  ...Array.from({ length: 120 }, (_, index): CatalogSeed => {
    const n = index + 6
    return { id: `cat-${n}`, name: `Linh kiện điện tử loại ${n}`, itemCode: `LK-${String(n).padStart(3, '0')}`, hsCode: '85423900' }
  }),
]

/** One page of `items`, using the item offset as the cursor. */
function paginate<T>(items: T[], cursor?: string, limit = DEFAULT_PAGE_SIZE): { items: T[]; nextCursor: string | null } {
  const start = cursor ? Number(cursor) : 0
  const end = start + limit
  return { items: items.slice(start, end), nextCursor: end < items.length ? String(end) : null }
}

/** REPOSITORY: in-memory stand-in for Platform, for local development only. No latency, no network failures. */
export class MockCustomsDeclarationRepository implements CustomsDeclarationRepository, GoodsCatalogRepository {
  private readonly shipments = new Map<string, ShipmentState>()

  constructor(private readonly cache: CustomsDeclarationCache) {}

  // --- Reads (answered from the cache while fresh, like the HTTP repository) ---

  getDeclaration(shipmentId: string, signal?: AbortSignal): Promise<CustomsDeclaration> {
    return this.cache.readDeclaration(
      shipmentId,
      async (loadSignal) => {
        loadSignal.throwIfAborted()
        return this.declaration(shipmentId, this.shipment(shipmentId))
      },
      signal,
    )
  }

  listGoodsItems(shipmentId: string, request?: GoodsItemPageRequest, signal?: AbortSignal): Promise<GoodsItemPage> {
    return this.cache.readGoodsItems(
      shipmentId,
      request,
      async (loadSignal) => {
        loadSignal.throwIfAborted()
        return paginate(this.shipment(shipmentId).goodsItems, request?.cursor, request?.limit)
      },
      signal,
    )
  }

  listGoodsCatalog(shipmentId: string, request?: GoodsCatalogPageRequest, signal?: AbortSignal): Promise<GoodsCatalogPage> {
    return this.cache.readCatalog(
      shipmentId,
      request,
      async (loadSignal) => {
        loadSignal.throwIfAborted()
        const matching = this.catalog(this.shipment(shipmentId).goodsItems).filter((item) => item.matches(request?.q ?? ''))
        return paginate(matching, request?.cursor, request?.limit)
      },
      signal,
    )
  }

  refreshGoodsCatalog(shipmentId: string): void {
    this.cache.invalidateCatalog(shipmentId)
  }

  subscribe(shipmentId: string, listener: CustomsDeclarationEventListener): () => void {
    return this.cache.subscribe(shipmentId, listener)
  }

  // --- Writes ---

  async importGoodsFromCatalog(shipmentId: string, request: GoodsImportRequest, signal?: AbortSignal): Promise<GoodsImportResponse> {
    signal?.throwIfAborted()
    const state = this.shipment(shipmentId)
    if (request.expectedRevision !== String(state.revision)) {
      this.cache.invalidateShipment(shipmentId)
      throw new CustomsDeclarationRevisionConflictError()
    }

    const notFound: string[] = []
    const skippedDuplicates: GoodsCatalogSkippedDuplicate[] = []
    const toAdd: CatalogSeed[] = []
    for (const id of request.catalogItemIds) {
      const seed = CATALOG_SEED.find((item) => item.id === id)
      const matched = seed ? state.goodsItems.filter((goods) => goods.itemCode === seed.itemCode) : []
      if (!seed) notFound.push(id)
      else if (matched.length > 0) {
        skippedDuplicates.push({ catalogItemId: id, name: seed.name, matchedGoodsItemIds: matched.map((goods) => goods.id) })
      } else toAdd.push(seed)
    }

    if (state.goodsItems.length + toAdd.length > MAX_GOODS_ITEMS) {
      throw new CustomsDeclarationGoodsLimitExceededError()
    }

    const added = toAdd.map(
      (seed, index) =>
        new GoodsItem({
          id: `goods-${seed.id}`,
          position: state.goodsItems.length + index + 1,
          itemCode: seed.itemCode,
          hsCode: seed.hsCode,
          description: seed.name,
        }),
    )
    state.goodsItems.push(...added)
    if (added.length > 0) state.revision += 1

    const customsDeclaration = this.declaration(shipmentId, state)
    this.cache.applyCatalogImport(shipmentId, customsDeclaration, {
      added: added.length,
      expectedRevision: request.expectedRevision,
    })

    return {
      customsDeclaration,
      requested: request.catalogItemIds.length,
      added: added.length,
      skippedDuplicates,
      notFound,
      droppedFields: [],
    }
  }

  async updateGoodsItems(shipmentId: string, request: UpdateGoodsItemsRequest, signal?: AbortSignal): Promise<UpdateGoodsItemsResponse> {
    signal?.throwIfAborted()
    const state = this.shipment(shipmentId)
    if (request.expectedRevision !== String(state.revision)) {
      this.cache.invalidateShipment(shipmentId)
      throw new CustomsDeclarationRevisionConflictError()
    }

    const updates = new Map(request.items.map((item) => [item.id, item]))
    state.goodsItems = state.goodsItems.map((item) => {
      const update = updates.get(item.id)
      return update
        ? new GoodsItem({
            id: item.id,
            position: item.position,
            itemCode: update.itemCode,
            hsCode: update.hsCode,
            description: update.description,
          })
        : item
    })
    state.revision += 1

    const nextRevision = String(state.revision)
    this.cache.applyGoodsItemsUpdate(shipmentId, request.expectedRevision, nextRevision)

    return { revision: nextRevision }
  }

  private shipment(shipmentId: string): ShipmentState {
    let state = this.shipments.get(shipmentId)
    if (!state) {
      state = {
        revision: 1,
        goodsItems: [
          new GoodsItem({ id: 'goods-1', position: 1, itemCode: 'AT-001', hsCode: '61091000', description: 'Áo thun cotton' }),
          new GoodsItem({ id: 'goods-2', position: 2, itemCode: null, hsCode: '85171200', description: 'Điện thoại di động' }),
        ],
      }
      this.shipments.set(shipmentId, state)
    }
    return state
  }

  private declaration(shipmentId: string, state: ShipmentState): CustomsDeclaration {
    return new CustomsDeclaration({ id: `declaration-${shipmentId}`, revision: String(state.revision), shipmentId })
  }

  private catalog(goodsItems: GoodsItem[]): GoodsCatalogItem[] {
    const itemCodes = new Set(goodsItems.map((goods) => goods.itemCode))
    return CATALOG_SEED.map(
      (seed) =>
        new GoodsCatalogItem({
          ...seed,
          originCountryCode: 'VN',
          unit1Code: 'PCE',
          unit2Code: null,
          importTariffCode: null,
          vatTariffCode: null,
          inDeclaration: itemCodes.has(seed.itemCode),
        }),
    )
  }
}
