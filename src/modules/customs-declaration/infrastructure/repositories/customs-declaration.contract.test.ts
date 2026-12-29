import {describe, expect, it} from 'vitest';

import {createPlatformApiClient} from '@/lib/infrastructure/platform-api';
import type {
  CustomsDeclarationEvent,
  CustomsDeclarationRepository,
  GoodsCatalogRepository,
} from '../../application';
import {HttpCustomsDeclarationRepository} from './http-customs-declaration.repository';
import {MockCustomsDeclarationRepository} from './mock-customs-declaration.repository';

type CustomsDeclarationAdapter = CustomsDeclarationRepository &
  GoodsCatalogRepository;

const CATALOG_FIXTURE = [
  {id: 'cat-1', name: 'Áo thun cotton', itemCode: 'AT-001', hsCode: '61091000'},
  {id: 'cat-2', name: 'Quần jean nam', itemCode: 'QJ-002', hsCode: '62034200'},
  {id: 'cat-3', name: 'Giày thể thao', itemCode: 'GT-003', hsCode: '64041100'},
] as const;

function createHttpFixture(): CustomsDeclarationAdapter {
  const shipments = new Map(
    ['a', 'b'].map(id => [
      id,
      {
        revision: 1,
        goods: [
          {
            id: 'goods-1',
            position: 1,
            data: {
              itemCode: 'AT-001' as string | null,
              hsCode: '61091000' as string | null,
              description: 'Áo thun cotton' as string | null,
            },
          },
          {
            id: 'goods-2',
            position: 2,
            data: {
              itemCode: null as string | null,
              hsCode: '85171200' as string | null,
              description: 'Điện thoại di động' as string | null,
            },
          },
        ],
      },
    ]),
  );

  const client = createPlatformApiClient({
    basePath: 'https://platform.test',
    fetchImpl: async (input, init) => {
      const {pathname, searchParams} = new URL(input);
      const shipment = shipments.get(pathname.split('/')[4])!;

      if (init?.body) {
        const {expectedRevision} = JSON.parse(String(init.body));
        if (expectedRevision !== String(shipment.revision)) {
          return Response.json({code: 'REVISION_CONFLICT'}, {status: 409});
        }

        shipment.revision += 1;
      }

      if (pathname.endsWith('/customs-declaration')) {
        return Response.json({revision: String(shipment.revision)});
      }

      if (init?.method === 'PUT' && pathname.endsWith('/goods')) {
        const body = JSON.parse(String(init.body)) as {
          items: Array<{
            id: string;
            itemCode: string | null;
            hsCode: string | null;
            description: string | null;
          }>;
        };

        const updates = new Map(body.items.map(item => [item.id, item]));

        for (const row of shipment.goods) {
          const update = updates.get(row.id);
          if (update) {
            row.data = {
              itemCode: update.itemCode,
              hsCode: update.hsCode,
              description: update.description,
            };
          }
        }

        return Response.json({revision: String(shipment.revision)});
      }

      if (init?.method === 'POST' && pathname.endsWith('/goods/from-catalog')) {
        const body = JSON.parse(String(init.body)) as {
          catalogItemIds: string[];
          position?: number;
        };

        const notFound: string[] = [];

        const skippedDuplicates: Array<{
          catalogItemId: string;
          name: string;
          matchedGoodsItemIds: string[];
        }> = [];

        const addedRows: typeof shipment.goods = [];
        let added = 0;

        for (const id of body.catalogItemIds) {
          const seed = CATALOG_FIXTURE.find(item => item.id === id);
          if (!seed) {
            notFound.push(id);
            continue;
          }

          const matched = [...shipment.goods, ...addedRows].filter(
            row => row.data.itemCode === seed.itemCode,
          );

          if (matched.length > 0) {
            skippedDuplicates.push({
              catalogItemId: id,
              name: seed.name,
              matchedGoodsItemIds: matched.map(row => row.id),
            });

            continue;
          }

          addedRows.push({
            id: `goods-${seed.id}`,
            position: addedRows.length + 1,
            data: {
              itemCode: seed.itemCode,
              hsCode: seed.hsCode,
              description: seed.name,
            },
          });

          added += 1;
        }

        const requestedPosition = body.position ?? shipment.goods.length + 1;

        const insertionIndex = Math.min(
          Math.max(requestedPosition - 1, 0),
          shipment.goods.length,
        );

        shipment.goods.splice(insertionIndex, 0, ...addedRows);

        shipment.goods.forEach((row, index) => {
          row.position = index + 1;
        });

        return Response.json({
          revision: String(shipment.revision),
          catalogImport: {
            requested: body.catalogItemIds.length,
            added,
            skippedDuplicates,
            notFound,
            droppedFields: [],
          },
        });
      }

      if (pathname.endsWith('/goods-catalog')) {
        const needle = (searchParams.get('q') ?? '').trim().toLowerCase();
        const itemCodes = new Set(shipment.goods.map(row => row.data.itemCode));

        const filtered = CATALOG_FIXTURE.filter(
          seed =>
            !needle ||
            seed.name.toLowerCase().includes(needle) ||
            seed.itemCode.toLowerCase().includes(needle),
        ).map(seed => ({
          ...seed,
          originCountryCode: 'VN',
          unit1Code: 'PCE',
          unit2Code: null,
          importTariffCode: null,
          vatTariffCode: null,
          inDeclaration: itemCodes.has(seed.itemCode),
        }));

        const start = Number(searchParams.get('cursor') ?? 0);
        const end = start + Number(searchParams.get('limit') ?? 50);

        return Response.json({
          items: filtered.slice(start, end),
          nextCursor: end < filtered.length ? String(end) : null,
        });
      }

      const start = Number(searchParams.get('cursor') ?? 0);
      const end = start + Number(searchParams.get('limit') ?? 50);

      return Response.json({
        items: shipment.goods.slice(start, end),
        nextCursor: end < shipment.goods.length ? String(end) : null,
      });
    },
  });

  return new HttpCustomsDeclarationRepository(client);
}

const adapters: {name: string; create: () => CustomsDeclarationAdapter}[] = [
  {name: 'HTTP', create: createHttpFixture},
  {name: 'in-memory', create: () => new MockCustomsDeclarationRepository()},
];

describe.each(adapters)('$name customs declaration contract', ({create}) => {
  it('continues after the returned cursor without repeating the first page', async () => {
    const repository = create();
    const first = await repository.listGoodsItems('a', {limit: 1});

    expect(first.items.map(item => item.id)).toEqual(['goods-1']);
    expect(first.nextCursor).not.toBeNull();

    const second = await repository.listGoodsItems('a', {
      cursor: first.nextCursor!,
      limit: 1,
    });

    expect(second.items.map(item => item.id)).toEqual(['goods-2']);
    expect(second.nextCursor).toBeNull();
  });

  it('does not change shipment B when saving A', async () => {
    const repository = create();

    await repository.listGoodsItems('a');

    await repository.updateGoodsItems('a', {
      items: [
        {
          id: 'goods-1',
          itemCode: 'AT-001',
          hsCode: '61091000',
          description: 'Edited in A',
        },
      ],
    });

    expect((await repository.listGoodsItems('a')).items[0].description).toBe(
      'Edited in A',
    );

    expect((await repository.listGoodsItems('b')).items[0].description).toBe(
      'Áo thun cotton',
    );
  });

  it('updates cached pages and notifies only the shipment whose goods changed', async () => {
    const repository = create();
    const options = {limit: 1};
    const original = await repository.listGoodsItems('a', options);

    expect(await repository.listGoodsItems('a', options)).toBe(original);

    const otherShipment = await repository.listGoodsItems('b', options);
    const catalogQuery = {q: 'AT-001'};

    expect(
      (await repository.listGoodsCatalog('a', catalogQuery)).items[0]
        .inDeclaration,
    ).toBe(true);

    const events: CustomsDeclarationEvent[] = [];
    const unsubscribe = repository.subscribe('a', event => events.push(event));

    const items = [
      {
        id: 'goods-1',
        itemCode: null,
        hsCode: '61091000',
        description: 'Edited',
      },
    ];

    await repository.updateGoodsItems('a', {items});

    expect(
      (await repository.listGoodsItems('a', options)).items[0].description,
    ).toBe('Edited');

    expect(
      (await repository.listGoodsCatalog('a', catalogQuery)).items[0]
        .inDeclaration,
    ).toBe(false);

    expect(await repository.listGoodsItems('b', options)).toBe(otherShipment);

    expect(events).toEqual([
      {type: 'GOODS_ITEMS_UPDATED', items},
      {type: 'CATALOG_INVALIDATED'},
    ]);

    unsubscribe();
    repository.refreshGoodsItems('a');
    expect(events).toHaveLength(2);
  });

  it('lists goods catalog with search filter, cursor pagination, and inDeclaration markers', async () => {
    const repository = create();
    const page1 = await repository.listGoodsCatalog('a', {limit: 1});

    expect(page1.items.map(item => item.id)).toEqual(['cat-1']);
    expect(page1.items[0].inDeclaration).toBe(true);
    expect(page1.nextCursor).not.toBeNull();

    const page2 = await repository.listGoodsCatalog('a', {
      cursor: page1.nextCursor!,
      limit: 1,
    });

    expect(page2.items.map(item => item.id)).toEqual(['cat-2']);
    expect(page2.items[0].inDeclaration).toBe(false);

    const filtered = await repository.listGoodsCatalog('a', {q: 'QJ-002'});

    expect(filtered.items.map(item => item.id)).toEqual(['cat-2']);
  });

  it('imports catalog items and reports duplicates and missing IDs', async () => {
    const repository = create();
    const goodsBefore = await repository.listGoodsItems('a', {limit: 50});

    expect(goodsBefore.items).toHaveLength(2);

    const catalogBefore = await repository.listGoodsCatalog('a', {
      q: 'QJ-002',
      limit: 50,
    });

    expect(catalogBefore.items[0].inDeclaration).toBe(false);

    const response = await repository.importGoodsFromCatalog('a', {
      catalogItemIds: ['cat-2', 'cat-1', 'cat-missing'],
    });

    expect(response.requested).toBe(3);
    expect(response.added).toBe(1);

    expect(response.skippedDuplicates).toEqual([
      {
        catalogItemId: 'cat-1',
        name: 'Áo thun cotton',
        matchedGoodsItemIds: ['goods-1'],
      },
    ]);

    expect(response.notFound).toEqual(['cat-missing']);

    const reloadedGoods = await repository.listGoodsItems('a', {limit: 50});

    expect(reloadedGoods.items.map(item => item.itemCode)).toContain('QJ-002');

    const catalogAfter = await repository.listGoodsCatalog('a', {
      q: 'QJ-002',
      limit: 50,
    });

    expect(catalogAfter.items[0].inDeclaration).toBe(true);
  });

  it('inserts imported goods at an explicit 1-based position', async () => {
    const repository = create();

    await repository.importGoodsFromCatalog('a', {
      catalogItemIds: ['cat-2'],
      position: 2,
    });

    const rows = (await repository.listGoodsItems('a', {limit: 50})).items;

    expect(rows.map(item => item.id)).toEqual([
      'goods-1',
      'goods-cat-2',
      'goods-2',
    ]);

    expect(rows.map(item => item.position)).toEqual([1, 2, 3]);
  });
});
