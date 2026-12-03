import { InMemoryCacheManager, type CacheManager } from '@/lib/infrastructure/cache-manager'

import type {
  CustomsDeclarationRepository,
  GoodsCatalogPage,
  GoodsCatalogPageRequest,
  GoodsCatalogRepository,
  GoodsCatalogSkippedDuplicate,
  GoodsImportRequest,
  GoodsImportResponse,
  GoodsItemPage,
  GoodsItemPageRequest,
  GoodsItemsChange,
  ReadOptions,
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
import { CustomsDeclarationCacheStore } from '../cache/customs-declaration-cache.store'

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
  private readonly store: CustomsDeclarationCacheStore
  private readonly shipments = new Map<string, ShipmentState>()

  constructor(cache: CacheManager = new InMemoryCacheManager()) {
    this.store = new CustomsDeclarationCacheStore(cache, 'customs-declaration.mock')
  }

  // --- Snapshots & Subscriptions ---

  getCachedDeclaration(shipmentId: string): CustomsDeclaration | null {
    return this.store.getDeclaration(shipmentId)
  }

  subscribeDeclaration(shipmentId: string, listener: () => void): () => void {
    return this.store.subscribeDeclaration(shipmentId, listener)
  }

  getCachedGoodsItems(shipmentId: string, request?: GoodsItemPageRequest): GoodsItemPage | null {
    return this.store.getGoodsItems(shipmentId, request)
  }

  subscribeGoodsItems(shipmentId: string, listener: (change: GoodsItemsChange) => void): () => void {
    return this.store.subscribeGoodsItems(shipmentId, listener)
  }

  // --- Reads ---

  async getDeclaration(shipmentId: string, options?: ReadOptions): Promise<CustomsDeclaration> {
    options?.signal?.throwIfAborted()
    if (options?.policy !== 'network-only') {
      const cached = this.store.getFreshDeclaration(shipmentId)
      if (cached) return cached
    }
    const next = this.declaration(shipmentId, this.shipment(shipmentId))
    this.store.setDeclaration(shipmentId, next)
    return next
  }

  async listGoodsItems(shipmentId: string, request?: GoodsItemPageRequest, options?: ReadOptions): Promise<GoodsItemPage> {
    options?.signal?.throwIfAborted()
    if (options?.policy !== 'network-only') {
      const cached = this.store.getFreshGoodsItems(shipmentId, request)
      if (cached) return cached
    }
    const page = paginate(this.shipment(shipmentId).goodsItems, request?.cursor, request?.limit)
    this.store.setGoodsItems(shipmentId, request, page)
    return page
  }

  async listGoodsCatalog(shipmentId: string, request?: GoodsCatalogPageRequest, signal?: AbortSignal): Promise<GoodsCatalogPage> {
    signal?.throwIfAborted()
    const matching = this.catalog(this.shipment(shipmentId).goodsItems).filter((item) => item.matches(request?.q ?? ''))
    return paginate(matching, request?.cursor, request?.limit)
  }

  // --- Writes ---

  async importGoodsFromCatalog(shipmentId: string, request: GoodsImportRequest, signal?: AbortSignal): Promise<GoodsImportResponse> {
    signal?.throwIfAborted()
    const state = this.shipment(shipmentId)
    if (request.expectedRevision !== String(state.revision)) {
      this.store.invalidateShipment(shipmentId)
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
    state.revision += 1

    const customsDeclaration = this.declaration(shipmentId, state)
    this.store.applyCatalogImport(shipmentId, customsDeclaration)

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
      this.store.invalidateShipment(shipmentId)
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
    this.store.applyGoodsItemsUpdate(shipmentId, nextRevision, request.items)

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
