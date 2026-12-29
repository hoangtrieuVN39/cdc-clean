import {describe, expect, it, vi} from 'vitest';

import {createPlatformApiClient} from '@/lib/infrastructure/platform-api';
import {CustomsDeclarationRevisionConflictError} from '../../domain';
import {HttpCustomsDeclarationRepository} from './http-customs-declaration.repository';

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {'content-type': 'application/json'},
  });

const goodsItemsPayload = (description = 'Áo thun') => ({
  items: [
    {
      id: 'g-1',
      position: 1,
      data: {itemCode: 'AT-001', hsCode: '61091000', description},
    },
  ],
  nextCursor: null,
});

const catalogPayload = (name: string) => ({
  items: [
    {
      id: 'cat-1',
      name,
      itemCode: 'AT-001',
      hsCode: '61091000',
      originCountryCode: 'VN',
      unit1Code: 'PCE',
      unit2Code: null,
      importTariffCode: null,
      vatTariffCode: null,
      inDeclaration: false,
    },
  ],
  nextCursor: null,
});

function setup(
  fetchImpl: (input: string, init?: RequestInit) => Promise<Response>,
) {
  const fetch = vi.fn(fetchImpl);

  const repo = new HttpCustomsDeclarationRepository(
    createPlatformApiClient({
      basePath: 'https://platform.test',
      fetchImpl: fetch,
    }),
  );

  return {repo, fetch};
}

describe('HttpCustomsDeclarationRepository', () => {
  it('reads goods and catalogue from their Platform endpoints', async () => {
    const {repo, fetch} = setup(async input => {
      if (input.includes('/goods-catalog')) {
        return jsonResponse(200, catalogPayload('Áo'));
      }

      return jsonResponse(200, goodsItemsPayload());
    });

    expect(
      (await repo.listGoodsItems('ship-1', {cursor: 'c1', limit: 20})).items[0]
        .description,
    ).toBe('Áo thun');

    expect(
      (await repo.listGoodsCatalog('ship-1', {q: 'áo', limit: 10})).items[0]
        .name,
    ).toBe('Áo');

    expect(fetch.mock.calls.map(([input]) => input)).toEqual([
      'https://platform.test/api/v1/shipments/ship-1/customs-declaration/goods?cursor=c1&limit=20',
      `https://platform.test/api/v1/shipments/ship-1/customs-declaration/goods-catalog?q=${encodeURIComponent('áo')}&limit=10`,
    ]);
  });

  describe('revision', () => {
    const edit = {
      items: [
        {
          id: 'g-1',
          itemCode: 'AT-001',
          hsCode: '61091000',
          description: 'Áo mới',
        },
      ],
    };

    /** Platform with one declaration: a write needs the current revision and moves it on by one. */
    function setupPlatform() {
      const platform = {revision: 1};

      const {repo, fetch} = setup(async (input, init) => {
        if (init?.method === 'PUT' || init?.method === 'POST') {
          const body = JSON.parse(String(init.body));
          if (body.expectedRevision !== `r${platform.revision}`) {
            return jsonResponse(409, {code: 'REVISION_CONFLICT'});
          }

          platform.revision += 1;

          return jsonResponse(200, {
            revision: `r${platform.revision}`,
            catalogImport: {
              requested: 1,
              added: 1,
              skippedDuplicates: [],
              notFound: [],
              droppedFields: [],
            },
          });
        }

        return input.includes('/goods')
          ? jsonResponse(200, goodsItemsPayload())
          : jsonResponse(200, {revision: `r${platform.revision}`});
      });

      const events: string[] = [];

      repo.subscribe('ship-1', event => events.push(event.type));

      const sentRevisions = () =>
        fetch.mock.calls
          .filter(([, init]) => init?.body)
          .map(([, init]) => JSON.parse(String(init?.body)).expectedRevision);

      return {repo, fetch, platform, events, sentRevisions};
    }

    it('reads the revision before the first page of goods, and not for later pages', async () => {
      const {repo, fetch} = setupPlatform();

      await repo.listGoodsItems('ship-1');
      await repo.listGoodsItems('ship-1', {cursor: 'c1'});

      expect(
        fetch.mock.calls.map(([input]) => input.split('/ship-1/')[1]),
      ).toEqual([
        'customs-declaration',
        'customs-declaration/goods',
        'customs-declaration/goods?cursor=c1',
      ]);
    });

    it('sends each write with the revision the previous one returned', async () => {
      const {repo, fetch, sentRevisions} = setupPlatform();

      await repo.listGoodsItems('ship-1');
      await repo.updateGoodsItems('ship-1', edit);
      await repo.updateGoodsItems('ship-1', edit);
      await repo.importGoodsFromCatalog('ship-1', {catalogItemIds: ['cat-1']});

      expect(sentRevisions()).toEqual(['r1', 'r2', 'r3']);

      const [url, init] = fetch.mock.calls[2];

      expect(url).toBe(
        'https://platform.test/api/v1/shipments/ship-1/customs-declaration/goods',
      );

      expect(init?.method).toBe('PUT');
      expect(init?.keepalive).toBe(true);

      expect(JSON.parse(String(init?.body))).toEqual({
        expectedRevision: 'r1',
        items: edit.items,
      });
    });

    it('asks screens to reload after a conflict and sends nothing until they did', async () => {
      const {repo, platform, events, sentRevisions} = setupPlatform();

      await repo.listGoodsItems('ship-1');
      platform.revision = 5;

      await expect(repo.updateGoodsItems('ship-1', edit)).rejects.toThrow(
        CustomsDeclarationRevisionConflictError,
      );

      expect(events).toEqual(['GOODS_ITEMS_INVALIDATED', 'CATALOG_INVALIDATED']);

      await expect(repo.updateGoodsItems('ship-1', edit)).rejects.toThrow(
        CustomsDeclarationRevisionConflictError,
      );

      expect(sentRevisions()).toEqual(['r1']);

      await repo.listGoodsItems('ship-1');
      await repo.updateGoodsItems('ship-1', edit);
      expect(sentRevisions()).toEqual(['r1', 'r5']);
    });

    it('lets an import run again after a conflict, with the revision read anew', async () => {
      const {repo, platform, sentRevisions} = setupPlatform();
      const request = {catalogItemIds: ['cat-1']};

      await repo.listGoodsItems('ship-1');
      platform.revision = 5;

      await expect(
        repo.importGoodsFromCatalog('ship-1', request),
      ).rejects.toThrow(CustomsDeclarationRevisionConflictError);

      await repo.importGoodsFromCatalog('ship-1', request);
      expect(sentRevisions()).toEqual(['r1', 'r5']);
    });

    it('does not let a slow read replace the revision of a save that finished meanwhile', async () => {
      const {repo, fetch, sentRevisions} = setupPlatform();

      await repo.listGoodsItems('ship-1');

      const respond = fetch.getMockImplementation()!;
      const slowReads: Array<() => void> = [];

      // From now on Platform answers a revision read at once, but the answer arrives only when released.
      fetch.mockImplementation(async (input, init) => {
        const response = await respond(input, init);

        if (input.endsWith('/customs-declaration')) {
          await new Promise<void>(resolve => slowReads.push(resolve));
        }

        return response;
      });

      const read = repo.listGoodsItems('ship-1', {limit: 10});

      await vi.waitFor(() => expect(slowReads).toHaveLength(1));
      await repo.updateGoodsItems('ship-1', edit);
      slowReads[0]();

      // The cache reads again because of the save; the next save starts before that answer.
      await vi.waitFor(() => expect(slowReads).toHaveLength(2));
      await repo.updateGoodsItems('ship-1', edit);
      expect(sentRevisions()).toEqual(['r1', 'r2']);

      fetch.mockImplementation(respond);
      slowReads[1]();
      await read;
    });

    it('keeps the revision and the rows when a save gets no answer', async () => {
      const {repo, fetch, events, sentRevisions} = setupPlatform();

      await repo.listGoodsItems('ship-1');
      fetch.mockRejectedValueOnce(new TypeError('network'));
      await expect(repo.updateGoodsItems('ship-1', edit)).rejects.toThrow();
      expect(events).toEqual([]);

      await repo.updateGoodsItems('ship-1', edit);
      expect(sentRevisions()).toEqual(['r1', 'r1']);
    });
  });

  it('refreshes goods after every import attempt, because a lost answer may hide rows Platform already added', async () => {
    let isOffline = true;

    const {repo} = setup(async () => {
      if (isOffline) {
        throw new TypeError('network');
      }

      return jsonResponse(200, {
        revision: 'r1',
        catalogImport: {
          requested: 1,
          added: 0,
          skippedDuplicates: [
            {catalogItemId: 'cat-1', name: 'Áo', matchedGoodsItemIds: ['g-1']},
          ],
          notFound: [],
          droppedFields: [],
        },
      });
    });

    const events: string[] = [];

    repo.subscribe('ship-1', event => events.push(event.type));

    await expect(
      repo.importGoodsFromCatalog('ship-1', {catalogItemIds: ['cat-1']}),
    ).rejects.toThrow();

    expect(events).toEqual(['GOODS_ITEMS_INVALIDATED', 'CATALOG_INVALIDATED']);

    isOffline = false;
    await repo.importGoodsFromCatalog('ship-1', {catalogItemIds: ['cat-1']});
    expect(events).toHaveLength(4);
  });

  it('maps 422 validation errors to domain error', async () => {
    const {repo} = setup(async (input, init) => {
      if (init?.method === 'PUT') {
        return jsonResponse(422, {
          code: 'INVALID',
          message: 'HS code is invalid',
        });
      }

      return jsonResponse(200, {revision: 'r1', ...goodsItemsPayload()});
    });

    await repo.listGoodsItems('ship-1');

    await expect(repo.updateGoodsItems('ship-1', {items: []})).rejects.toThrow(
      'HS code is invalid',
    );
  });
});
