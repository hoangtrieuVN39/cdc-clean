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
} from '../../application';
import {CustomsDeclarationCache} from '../cache/customs-declaration.cache';
import {
  CustomsDeclarationGoodsLimitExceededError,
  GoodsCatalogItem,
  GoodsItem,
} from '../../domain';

const DEFAULT_PAGE_SIZE = 50;
const MAX_GOODS_ITEMS = 200;

interface CatalogSeed {
  id: string;
  name: string;
  itemCode: string;
  hsCode: string;
}

const CATALOG_SEED: CatalogSeed[] = [
  {id: 'cat-1', name: 'Áo thun cotton', itemCode: 'AT-001', hsCode: '61091000'},
  {id: 'cat-2', name: 'Quần jean nam', itemCode: 'QJ-002', hsCode: '62034200'},
  {id: 'cat-3', name: 'Giày thể thao', itemCode: 'GT-003', hsCode: '64041100'},
  {id: 'cat-4', name: 'Túi xách da', itemCode: 'TX-004', hsCode: '42022100'},
  {id: 'cat-5', name: 'Mũ lưỡi trai', itemCode: 'ML-005', hsCode: '65050090'},
  ...Array.from({length: 120}, (_, index): CatalogSeed => {
    const itemNumber = index + 6;

    return {
      id: `cat-${itemNumber}`,
      name: `Linh kiện điện tử loại ${itemNumber}`,
      itemCode: `LK-${String(itemNumber).padStart(3, '0')}`,
      hsCode: '85423900',
    };
  }),
];

function paginate<T>(
  items: T[],
  cursor?: string,
  limit = DEFAULT_PAGE_SIZE,
): {items: T[]; nextCursor: string | null} {
  const start = cursor ? Number(cursor) : 0;
  const end = start + limit;

  return {
    items: items.slice(start, end),
    nextCursor: end < items.length ? String(end) : null,
  };
}

/** REPOSITORY: in-memory stand-in for Platform, for local development only. No latency, no network failures. */
export class MockCustomsDeclarationRepository
  implements CustomsDeclarationRepository, GoodsCatalogRepository
{
  private readonly shipments = new Map<string, GoodsItem[]>();

  constructor(private readonly cache = new CustomsDeclarationCache()) {}

  async listGoodsItems(
    shipmentId: string,
    request?: GoodsItemPageRequest,
    signal?: AbortSignal,
  ): Promise<GoodsItemPage> {
    return this.cache.readGoodsItems(
      shipmentId,
      request,
      loadSignal => {
        loadSignal.throwIfAborted();

        return Promise.resolve(
          paginate(
            this.getOrInitGoodsItems(shipmentId),
            request?.cursor,
            request?.limit,
          ),
        );
      },
      signal,
    );
  }

  async listGoodsCatalog(
    shipmentId: string,
    request?: GoodsCatalogPageRequest,
    signal?: AbortSignal,
  ): Promise<GoodsCatalogPage> {
    return this.cache.readCatalog(
      shipmentId,
      request,
      loadSignal => {
        loadSignal.throwIfAborted();

        const matching = this.buildCatalogItems(
          this.getOrInitGoodsItems(shipmentId),
        ).filter(item => item.matches(request?.q ?? ''));

        return Promise.resolve(
          paginate(matching, request?.cursor, request?.limit),
        );
      },
      signal,
    );
  }

  async importGoodsFromCatalog(
    shipmentId: string,
    request: GoodsImportRequest,
    signal?: AbortSignal,
  ): Promise<GoodsImportResponse> {
    signal?.throwIfAborted();

    const goodsItems = this.getOrInitGoodsItems(shipmentId);

    const notFound: string[] = [];
    const skippedDuplicates: GoodsCatalogSkippedDuplicate[] = [];
    const seedsToAdd: CatalogSeed[] = [];

    for (const catalogItemId of request.catalogItemIds) {
      const seed = CATALOG_SEED.find(item => item.id === catalogItemId);

      const matchedGoodsItems = seed
        ? goodsItems.filter(goodsItem => goodsItem.itemCode === seed.itemCode)
        : [];

      if (!seed) {
        notFound.push(catalogItemId);
      } else if (matchedGoodsItems.length > 0) {
        skippedDuplicates.push({
          catalogItemId,
          name: seed.name,
          matchedGoodsItemIds: matchedGoodsItems.map(goodsItem => goodsItem.id),
        });
      } else {
        seedsToAdd.push(seed);
      }
    }

    if (goodsItems.length + seedsToAdd.length > MAX_GOODS_ITEMS) {
      throw new CustomsDeclarationGoodsLimitExceededError();
    }

    const addedGoodsItems = seedsToAdd.map(
      (seed, index) =>
        new GoodsItem({
          id: `goods-${seed.id}`,
          position: index + 1,
          itemCode: seed.itemCode,
          hsCode: seed.hsCode,
          description: seed.name,
        }),
    );

    const requestedPosition = request.position ?? goodsItems.length + 1;

    const insertionIndex = Math.min(
      Math.max(requestedPosition - 1, 0),
      goodsItems.length,
    );

    if (addedGoodsItems.length > 0) {
      const updatedGoodsItems = [...goodsItems];

      updatedGoodsItems.splice(insertionIndex, 0, ...addedGoodsItems);

      this.shipments.set(
        shipmentId,
        updatedGoodsItems.map(
          (item, index) => new GoodsItem({...item, position: index + 1}),
        ),
      );

      this.cache.invalidateDeclaration(shipmentId);
    }

    return {
      requested: request.catalogItemIds.length,
      added: addedGoodsItems.length,
      skippedDuplicates,
      notFound,
      droppedFields: [],
    };
  }

  async updateGoodsItems(
    shipmentId: string,
    request: UpdateGoodsItemsRequest,
  ): Promise<void> {
    const goodsItems = this.getOrInitGoodsItems(shipmentId);
    const updates = new Map(request.items.map(item => [item.id, item]));

    this.shipments.set(
      shipmentId,
      goodsItems.map(item => {
        const update = updates.get(item.id);

        return update ? item.withEdits(update) : item;
      }),
    );

    this.cache.updateGoodsItems(shipmentId, request.items);
  }

  refreshGoodsCatalog(shipmentId: string): void {
    this.cache.invalidateCatalog(shipmentId);
  }

  refreshGoodsItems(shipmentId: string): void {
    this.cache.invalidateGoods(shipmentId);
  }

  subscribe(
    shipmentId: string,
    listener: CustomsDeclarationEventListener,
  ): () => void {
    return this.cache.subscribe(shipmentId, listener);
  }

  private getOrInitGoodsItems(shipmentId: string): GoodsItem[] {
    let items = this.shipments.get(shipmentId);
    if (!items) {
      items = [
        new GoodsItem({
          id: 'goods-1',
          position: 1,
          itemCode: 'AT-001',
          hsCode: '61091000',
          description: 'Áo thun cotton',
        }),
        new GoodsItem({
          id: 'goods-2',
          position: 2,
          itemCode: null,
          hsCode: '85171200',
          description: 'Điện thoại di động',
        }),
      ];

      this.shipments.set(shipmentId, items);
    }

    return items;
  }

  private buildCatalogItems(goodsItems: GoodsItem[]): GoodsCatalogItem[] {
    const existingItemCodes = new Set(
      goodsItems.map(goodsItem => goodsItem.itemCode),
    );

    return CATALOG_SEED.map(
      seed =>
        new GoodsCatalogItem({
          ...seed,
          originCountryCode: 'VN',
          unit1Code: 'PCE',
          unit2Code: null,
          importTariffCode: null,
          vatTariffCode: null,
          inDeclaration: existingItemCodes.has(seed.itemCode),
        }),
    );
  }
}
