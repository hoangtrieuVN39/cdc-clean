// @vitest-environment jsdom
import {act, renderHook, waitFor} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';

import {useCursorPagination, type Page} from './use-cursor-pagination';

type Load = (
  cursor: string | undefined,
  signal: AbortSignal,
) => Promise<Page<string>>;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;

  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return {promise, resolve, reject};
}

const page = (
  items: string[],
  nextCursor: string | null = null,
): Page<string> => ({items, nextCursor});

function render(load: Load, key = 'k', getId?: (item: string) => string) {
  return renderHook(({k, l}) => useCursorPagination(k, l, getId), {
    initialProps: {k: key, l: load},
  });
}

describe('useCursorPagination', () => {
  it('loads the first page, then the next one on demand', async () => {
    const load = vi.fn<Load>(async cursor =>
      cursor ? page(['b']) : page(['a'], 'two'),
    );

    const {result} = render(load);

    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.items).toEqual(['a']));
    expect(result.current.loading).toBe(false);
    expect(result.current.hasMore).toBe(true);

    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.items).toEqual(['a', 'b']));
    expect(result.current.hasMore).toBe(false);

    expect(load.mock.calls.map(([cursor]) => cursor)).toEqual([
      undefined,
      'two',
    ]);
  });

  it('dedupes appended items when getId is provided', async () => {
    const load = vi.fn<Load>(async cursor =>
      cursor ? page(['a', 'b']) : page(['a'], 'two'),
    );

    const {result} = render(load, 'k', item => item);

    await waitFor(() => expect(result.current.items).toEqual(['a']));
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.items).toEqual(['a', 'b']));
  });

  it('reports a failed first load as error, and loads again on reset', async () => {
    let fail = true;

    const {result} = render(async () =>
      fail ? Promise.reject(new Error('down')) : page(['a']),
    );

    await waitFor(() => expect(result.current.error).toBeInstanceOf(Error));
    expect(result.current.loading).toBe(false);

    fail = false;
    act(() => result.current.reset());
    expect(result.current.error).toBeNull();
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.items).toEqual(['a']));
  });

  it('keeps loaded rows when loading more fails, stops offering more, and retries the same cursor', async () => {
    let failMore = true;

    const load = vi.fn<Load>(async cursor => {
      if (!cursor) {
        return page(['a'], 'two');
      }

      if (failMore) {
        throw new Error('page 2 failed');
      }

      return page(['b']);
    });

    const {result} = render(load);

    await waitFor(() => expect(result.current.hasMore).toBe(true));

    act(() => result.current.loadMore());

    await waitFor(() =>
      expect(result.current.loadMoreError).toBeInstanceOf(Error),
    );

    expect(result.current.error).toBeNull();
    expect(result.current.items).toEqual(['a']);
    expect(result.current.hasMore).toBe(true);

    failMore = false;
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.items).toEqual(['a', 'b']));
    expect(result.current.error).toBeNull();

    expect(load.mock.calls.map(([cursor]) => cursor)).toEqual([
      undefined,
      'two',
      'two',
    ]);
  });

  it('updates items in place with setItems', async () => {
    const {result} = render(async () => page(['a', 'b']));

    await waitFor(() => expect(result.current.items).toEqual(['a', 'b']));

    act(() =>
      result.current.setItems(prev => prev.map(x => (x === 'b' ? 'B' : x))),
    );

    expect(result.current.items).toEqual(['a', 'B']);
  });

  it('cancels a pending load when replaced by key change and ignores late results', async () => {
    const first = deferred<Page<string>>();
    const signals = new Map<string, AbortSignal>();

    const forKey =
      (key: string): Load =>
      async (_cursor, signal) => {
        signals.set(key, signal);

        return key === 'a' ? first.promise : page([`from-${key}`]);
      };

    const {result, rerender} = render(forKey('a'), 'a');

    await waitFor(() => expect(signals.has('a')).toBe(true));

    rerender({k: 'b', l: forKey('b')});
    expect(result.current.items).toEqual([]);
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.items).toEqual(['from-b']));
    expect(signals.get('a')?.aborted).toBe(true);

    await act(async () => first.resolve(page(['late'])));
    expect(result.current.items).toEqual(['from-b']);
  });

  it('cancels its loads when it unmounts', async () => {
    let signal: AbortSignal | undefined;

    const {unmount} = render(async (_cursor, s) => {
      signal = s;

      return new Promise(() => undefined);
    });

    await waitFor(() => expect(signal).toBeDefined());

    unmount();
    expect(signal?.aborted).toBe(true);
  });

  it('abandons a pending next page on reset and ignores its late result', async () => {
    const oldPage = deferred<Page<string>>();

    const load = vi
      .fn<Load>()
      .mockResolvedValueOnce(page(['first'], 'two'))
      .mockReturnValueOnce(oldPage.promise)
      .mockResolvedValueOnce(page(['new first']));

    const {result} = render(load);

    await waitFor(() => expect(result.current.hasMore).toBe(true));
    act(() => result.current.loadMore());
    act(() => result.current.reset());
    await waitFor(() => expect(result.current.items).toEqual(['new first']));
    expect(load.mock.calls[1][1].aborted).toBe(true);

    await act(async () => oldPage.resolve(page(['stale second'])));
    expect(result.current.items).toEqual(['new first']);
  });
});
