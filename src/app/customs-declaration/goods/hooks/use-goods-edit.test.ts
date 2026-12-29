// @vitest-environment jsdom
import {act, renderHook} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {
  CustomsDeclarationRevisionConflictError,
  GoodsItem,
  type CustomsDeclarationService,
  type UpdateGoodsItemsRequest,
} from '@/modules/customs-declaration';

import {useGoodsEdit} from './use-goods-edit';

const WAIT_MS = 60_000;

const item = new GoodsItem({
  id: 'g1',
  position: 1,
  itemCode: 'AT-001',
  hsCode: '61091000',
  description: 'Áo thun',
});

const otherItem = new GoodsItem({
  id: 'g2',
  position: 2,
  itemCode: 'AT-002',
  hsCode: '61091000',
  description: 'Quần',
});

function setup(initialItems: GoodsItem[] = [item]) {
  const requests: UpdateGoodsItemsRequest[] = [];
  const answer: Array<() => void> = [];
  const fail: Array<(error: unknown) => void> = [];
  let items = initialItems;

  const service: Pick<CustomsDeclarationService, 'updateGoodsItems'> = {
    updateGoodsItems: (_shipmentId, request) => {
      requests.push(request);

      const {promise, resolve, reject} = Promise.withResolvers<void>();

      answer.push(() => resolve());
      fail.push(reject);

      return promise;
    },
  };

  const onFailure = vi.fn();

  const loadMore = vi.fn();
  // What the goods list shows besides its rows; `reload` changes it.
  let list = {loading: false, hasMore: false};

  const hook = renderHook(
    (currentItems: GoodsItem[]) =>
      useGoodsEdit(
        service,
        'shipment-1',
        {
          items: currentItems,
          loadingMore: false,
          error: null,
          loadMoreError: null,
          loadMore,
          ...list,
        },
        {onFailure},
      ),
    {initialProps: items},
  );

  /** Shows what the goods list holds at one moment of a reload. */
  const show = (rows: GoodsItem[], nextList: Partial<typeof list> = {}) => {
    items = rows;
    list = {loading: false, hasMore: false, ...nextList};
    hook.rerender(rows);
  };

  /** The repository empties the list to reload it, then refuses the save. */
  const conflict = (index: number) =>
    act(async () => {
      show([], {loading: true});
      fail[index](new CustomsDeclarationRevisionConflictError());
    });

  const tick = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));

  const settle = async (index: number) => {
    await act(async () => {
      const saved = requests[index].items[0];

      items = [new GoodsItem({...saved, position: item.position})];
      hook.rerender(items);
      answer[index]();
    });
  };

  const current = () => items;

  const type = (value: string) =>
    act(() => {
      hook.result.current.setField(item, 'description', value);
    });

  return {
    ...hook,
    requests,
    answer,
    fail,
    onFailure,
    loadMore,
    show,
    conflict,
    tick,
    settle,
    current,
    type,
  };
}

describe('useGoodsEdit auto-save', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('sends text typed during a save as a second request, then reports saved', async () => {
    const {result, requests, onFailure, tick, settle, current, type} = setup();

    expect(result.current.isUnsaved(item, 'description')).toBe(false);
    type('A');
    expect(result.current.status).toBe('unsaved');
    expect(result.current.isUnsaved(item, 'description')).toBe(true);
    expect(result.current.isUnsaved(item, 'itemCode')).toBe(false);
    await tick(WAIT_MS);
    expect(requests).toHaveLength(1);

    expect(requests[0]).toEqual({
      items: [
        {id: 'g1', itemCode: 'AT-001', hsCode: '61091000', description: 'A'},
      ],
    });

    expect(result.current.status).toBe('saving');

    // Typing while in flight does not start a second request immediately.
    type('AB');
    await tick(WAIT_MS);
    expect(requests).toHaveLength(1);

    await settle(0);
    expect(result.current.valueOf(current()[0], 'description')).toBe('AB');
    expect(result.current.isUnsaved(current()[0], 'description')).toBe(true);
    await tick(0);
    expect(requests).toHaveLength(2);

    expect(requests[1]).toEqual({
      items: [
        {id: 'g1', itemCode: 'AT-001', hsCode: '61091000', description: 'AB'},
      ],
    });

    await settle(1);
    expect(result.current.status).toBe('saved');
    expect(result.current.isUnsaved(current()[0], 'description')).toBe(false);
    expect(result.current.valueOf(current()[0], 'description')).toBe('AB');
    expect(onFailure).not.toHaveBeenCalled();
  });

  it('keeps drafts and reports failed when a save errors', async () => {
    const {result, requests, fail, onFailure, tick, settle, type} = setup();

    type('A');
    await tick(WAIT_MS);
    await act(async () => fail[0](new Error('network')));

    expect(result.current.status).toBe('failed');
    expect(result.current.isUnsaved(item, 'description')).toBe(true);
    expect(result.current.valueOf(item, 'description')).toBe('A');
    expect(onFailure).toHaveBeenCalledOnce();

    // Does not auto-retry while failed.
    await tick(WAIT_MS * 2);
    expect(requests).toHaveLength(1);

    act(() => void result.current.save());
    expect(requests).toHaveLength(2);
    await settle(1);
    expect(result.current.status).toBe('saved');
  });

  it('preserves a revert typed while the previous value is being saved', async () => {
    const {current, requests, settle, tick, type} = setup();

    type('Edited');
    await tick(WAIT_MS);

    type(item.description!);
    await settle(0);
    expect(current()[0].description).toBe('Edited');
    await tick(WAIT_MS);

    expect(requests).toHaveLength(2);
    expect(requests[1].items[0].description).toBe(item.description);
  });

  it('sends the old text again after a failed save, because Platform may have saved the edit anyway', async () => {
    const {answer, fail, requests, result, tick, type} = setup();

    type('Edited');
    await tick(WAIT_MS);
    await act(async () => fail[0](new Error('timeout')));

    type(item.description!);
    expect(result.current.status).toBe('unsaved');

    await tick(WAIT_MS);
    expect(requests).toHaveLength(2);
    expect(requests[1].items[0].description).toBe(item.description);

    // Once a save is confirmed, typing the saved text back is no longer a change.
    await act(async () => answer[1]());
    type('Again');
    type(item.description!);
    expect(result.current.status).not.toBe('unsaved');
  });

  it('sends the latest values from several fields at the deadline of the latest edit', async () => {
    const {result, requests, tick, settle, type} = setup();

    type('Before');
    await tick(30_000);
    act(() => result.current.setField(item, 'description', 'A'));
    act(() => result.current.setField(item, 'itemCode', 'B'));
    await tick(WAIT_MS - 1);
    expect(requests).toHaveLength(0);
    await tick(1);
    expect(requests).toHaveLength(1);

    expect(requests[0].items).toMatchObject([
      {itemCode: 'B', description: 'A'},
    ]);

    await settle(0);
    await tick(WAIT_MS);
    expect(requests).toHaveLength(1);
  });

  it('auto-saves after the debounce window without requiring blur', async () => {
    const {result, requests, tick} = setup();

    act(() => result.current.setField(item, 'description', 'A'));
    await tick(WAIT_MS - 1);
    expect(requests).toHaveLength(0);
    await tick(1);
    expect(requests).toHaveLength(1);
  });

  it('holds an invalid row and flushes valid unsaved drafts immediately on unmount', async () => {
    const {result, requests, tick, unmount} = setup();

    act(() => result.current.setField(item, 'hsCode', 'invalid'));
    await tick(WAIT_MS);
    expect(requests).toHaveLength(0);
    expect(result.current.status).toBe('invalid');
    act(() => result.current.setField(item, 'hsCode', '62034200'));
    unmount();
    expect(requests).toHaveLength(1);
    expect(requests[0].items[0].hsCode).toBe('62034200');
  });

  it('only warns while the tab may still stay open, then saves once when it closes', async () => {
    const {requests, type} = setup();

    type('Leaving');

    const beforeUnload = new Event('beforeunload', {cancelable: true});

    act(() => void window.dispatchEvent(beforeUnload));
    expect(beforeUnload.defaultPrevented).toBe(true);
    expect(requests).toHaveLength(0);

    act(() => void window.dispatchEvent(new Event('pagehide')));

    expect(requests.map(request => request.items[0].description)).toEqual([
      'Leaving',
    ]);
  });

  it('sends every draft at once when the tab closes during a save, including text typed meanwhile', async () => {
    const {requests, result, tick, type} = setup([item, otherItem]);

    type('first');
    act(() => result.current.setField(otherItem, 'description', 'done'));
    await tick(WAIT_MS);
    act(() => result.current.setField(item, 'itemCode', 'AT-9'));

    act(() => void window.dispatchEvent(new Event('pagehide')));
    expect(requests).toHaveLength(2);

    expect(requests[1].items).toEqual([
      {id: 'g1', itemCode: 'AT-9', hsCode: '61091000', description: 'first'},
      {id: 'g2', itemCode: 'AT-002', hsCode: '61091000', description: 'done'},
    ]);
  });

  it('tries once more when the save fails after the user left, and reports only the final failure', async () => {
    const {fail, onFailure, requests, tick, type, unmount} = setup();

    type('Edited');
    await tick(WAIT_MS);
    unmount();
    await act(async () => fail[0](new Error('late failure')));
    expect(requests).toHaveLength(2);
    expect(onFailure).not.toHaveBeenCalled();

    await act(async () => fail[1](new Error('late failure')));
    expect(requests).toHaveLength(2);

    expect(onFailure.mock.calls).toEqual([
      [{reason: 'leftUnsaved'}],
    ]);
  });

  it('reports a row held back as invalid when the user leaves', async () => {
    const {onFailure, requests, result, unmount} = setup();

    act(() => result.current.setField(item, 'hsCode', '123'));
    unmount();
    await act(async () => undefined);
    expect(requests).toHaveLength(0);
    expect(onFailure).toHaveBeenCalledOnce();
  });

  it('stays quiet and sends nothing twice when the running save covers everything', async () => {
    const {answer, onFailure, requests, tick, type, unmount} = setup();

    type('Edited');
    await tick(WAIT_MS);
    unmount();
    await act(async () => answer[0]());
    expect(requests).toHaveLength(1);
    expect(onFailure).not.toHaveBeenCalled();
  });

  it('saves on demand without waiting for the deadline and tells whether everything was saved', async () => {
    const {answer, requests, result, type} = setup();

    await expect(result.current.save()).resolves.toBe(true);
    expect(requests).toHaveLength(0);

    type('Now');

    let saved: Promise<boolean> | undefined;

    act(() => void (saved = result.current.save()));
    expect(requests).toHaveLength(1);
    await act(async () => answer[0]());
    await expect(saved).resolves.toBe(true);
  });

  it('waits for the running save, then sends what was typed meanwhile', async () => {
    const {answer, requests, result, tick, type} = setup();

    type('first');
    await tick(WAIT_MS);
    type('second');

    let saved: Promise<boolean> | undefined;

    act(() => void (saved = result.current.save()));
    expect(requests).toHaveLength(1);
    await act(async () => answer[0]());
    expect(requests).toHaveLength(2);
    await act(async () => answer[1]());
    await expect(saved).resolves.toBe(true);
  });

  it('saves the valid rows on demand but refuses to report success while a cell is invalid', async () => {
    const {onFailure, result} = setup();

    act(() => result.current.setField(item, 'hsCode', '123'));
    await act(async () => expect(await result.current.save()).toBe(false));

    expect(onFailure.mock.calls).toEqual([
      [{reason: 'invalidRows'}],
    ]);
  });

  it('does not send a saved row again when the next save starts before the screen updates', async () => {
    const {answer, requests, result, type} = setup([item, otherItem]);

    type('first');
    act(() => result.current.setField(otherItem, 'hsCode', '12'));
    act(() => void result.current.save());
    act(() => void result.current.save());
    await act(async () => answer[0]());
    expect(requests).toHaveLength(1);
  });

  it('keeps the values just saved when the same row is sent again before the screen updates', async () => {
    const {answer, requests, result, type} = setup();

    type('first');
    act(() => void result.current.save());
    act(() => result.current.setField(item, 'itemCode', 'AT-9'));
    act(() => void result.current.save());
    await act(async () => answer[0]());

    expect(requests[1].items).toEqual([
      {id: 'g1', itemCode: 'AT-9', hsCode: '61091000', description: 'first'},
    ]);
  });

  it('says so when text typed during the requested save is still unsaved, but not on top of a failure', async () => {
    const {answer, fail, onFailure, result, type} = setup();

    type('first');
    act(() => void result.current.save());
    type('second');
    await act(async () => answer[0]());

    expect(onFailure.mock.calls).toEqual([
      [{reason: 'typedMeanwhile'}],
    ]);

    onFailure.mockClear();
    act(() => void result.current.save());
    type('third');
    await act(async () => fail[1](new Error('offline')));

    expect(onFailure.mock.calls).toEqual([
      [{reason: 'saveFailed', error: new Error('offline')}],
    ]);
  });

  it('sends text typed during a save once more when the user leaves before that save finishes', async () => {
    const {answer, requests, tick, type, unmount} = setup();

    type('first');
    await tick(WAIT_MS);
    type('second');
    unmount();
    await act(async () => answer[0]());
    await act(async () => answer[1]?.());

    expect(requests.map(request => request.items[0].description)).toEqual([
      'first',
      'second',
    ]);
  });

  describe('after a revision conflict', () => {
    it('keeps the typed text and writes only the edited cells over the reloaded row on retry', async () => {
      const {answer, conflict, onFailure, requests, result, show, tick, type} =
        setup();

      type('Mine');
      act(() => void result.current.save());
      await conflict(0);
      expect(onFailure.mock.calls).toEqual([
        [
          {
            reason: 'saveFailed',
            error: expect.any(CustomsDeclarationRevisionConflictError),
          },
        ],
      ]);

      const reloaded = item.withEdits({
        itemCode: 'AT-001',
        hsCode: '62034200',
        description: 'Theirs',
      });

      show([reloaded]);
      expect(result.current.valueOf(reloaded, 'description')).toBe('Mine');
      expect(result.current.status).toBe('failed');
      await tick(WAIT_MS * 2);
      expect(requests).toHaveLength(1);

      act(() => void result.current.save());

      expect(requests[1].items).toEqual([
        {id: 'g1', itemCode: 'AT-001', hsCode: '62034200', description: 'Mine'},
      ]);

      await act(async () => answer[1]());
      expect(result.current.status).toBe('saved');
    });

    it('has nothing left to save when the lost save had reached Platform', async () => {
      const {conflict, result, show, type} = setup();

      type('Mine');
      act(() => void result.current.save());
      await conflict(0);

      show([
        item.withEdits({
          itemCode: 'AT-001',
          hsCode: '61091000',
          description: 'Mine',
        }),
      ]);

      expect(result.current.status).toBe('idle');
      await expect(result.current.save()).resolves.toBe(true);
    });

    it('does not send the outdated rows again for a save that was waiting', async () => {
      const {conflict, onFailure, requests, result, tick, type} = setup();

      type('Mine');
      await tick(WAIT_MS);

      let saved: Promise<boolean> | undefined;

      act(() => void (saved = result.current.save()));
      await conflict(0);
      await expect(saved).resolves.toBe(false);
      expect(requests).toHaveLength(1);
      expect(onFailure).toHaveBeenCalledOnce();
    });

    it('does not overwrite anything when the user already left, and says so', async () => {
      const {fail, onFailure, requests, tick, type, unmount} = setup();

      type('Mine');
      await tick(WAIT_MS);
      unmount();

      await act(async () =>
        fail[0](new CustomsDeclarationRevisionConflictError()),
      );

      expect(requests).toHaveLength(1);

      expect(onFailure.mock.calls).toEqual([
        [{reason: 'leftUnsaved'}],
      ]);
    });

    it('loads further pages until it finds the edited row', async () => {
      const {conflict, loadMore, result, show} = setup([item, otherItem]);

      act(() => result.current.setField(otherItem, 'description', 'Mine'));
      act(() => void result.current.save());
      await conflict(0);
      expect(loadMore).not.toHaveBeenCalled();

      show([item], {hasMore: true});
      expect(loadMore).toHaveBeenCalledOnce();

      show([item, otherItem], {hasMore: true});
      expect(loadMore).toHaveBeenCalledOnce();
      expect(result.current.valueOf(otherItem, 'description')).toBe('Mine');
    });

    it('drops the text of a row that no longer exists and says so', async () => {
      const {conflict, onFailure, result, show} = setup([item, otherItem]);

      act(() => result.current.setField(otherItem, 'description', 'Mine'));
      act(() => void result.current.save());
      await conflict(0);
      show([item]);

      expect(onFailure).toHaveBeenLastCalledWith({reason: 'rowsGone'});

      expect(result.current.status).toBe('idle');
      await expect(result.current.save()).resolves.toBe(true);
    });
  });
});
