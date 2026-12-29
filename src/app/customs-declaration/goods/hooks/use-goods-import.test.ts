// @vitest-environment jsdom
import {act, renderHook, waitFor} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';

import {createWebAppCore} from '@/app/di';
import {IMPORT_GOODS_FROM_CATALOG_USE_CASE} from '@/modules/customs-declaration';

import {useGoodsImport} from './use-goods-import';

const importResponse = {
  revision: 'r2',
  catalogImport: {
    requested: 1,
    added: 1,
    skippedDuplicates: [],
    notFound: [],
    droppedFields: [],
  },
};

function setup() {
  const fetch = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (_input, init) =>
      Response.json(
        init?.method === 'POST' ? importResponse : {revision: 'r1'},
      ),
    );

  const app = createWebAppCore({
    platformBaseUrl: 'http://platform.test',
    mode: 'test',
    customsDeclarationMockRequested: false,
  });

  const useCase = app.container.resolve(IMPORT_GOODS_FROM_CATALOG_USE_CASE);

  const findPost = () =>
    fetch.mock.calls.find(([, init]) => init?.method === 'POST');

  const render = () => renderHook(() => useGoodsImport(useCase, 'a'));

  return {fetch, findPost, render};
}

afterEach(() => vi.restoreAllMocks());

it('submits the given items and returns the import response', async () => {
  const {findPost, render} = setup();
  const {result} = render();

  let submitResult:
    Awaited<ReturnType<typeof result.current.submit>> | undefined;

  await act(async () => {
    submitResult = await result.current.submit(['cat-2']);
  });

  expect(submitResult).toEqual(importResponse.catalogImport);

  expect(JSON.parse(String(findPost()?.[1]?.body)).catalogItemIds).toEqual([
    'cat-2',
  ]);

  expect(result.current.importing).toBe(false);
});

it('cancels a running import on unmount', async () => {
  const {fetch, findPost, render} = setup();
  const respond = fetch.getMockImplementation()!;

  // Like the real fetch: a pending import settles only when its signal aborts.
  fetch.mockImplementation((input, init) =>
    init?.method === 'POST'
      ? new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          );
        })
      : respond(input, init),
  );

  const {result, unmount} = render();
  let outcome: Promise<unknown> | undefined;

  act(() => {
    outcome = result.current.submit(['cat-2']).catch(error => error);
  });

  await waitFor(() => expect(findPost()).toBeDefined());
  expect(result.current.importing).toBe(true);

  unmount();

  expect(findPost()?.[1]?.signal?.aborted).toBe(true);
  await expect(outcome).resolves.toMatchObject({name: 'AbortError'});
});
