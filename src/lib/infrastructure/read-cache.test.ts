import {describe, expect, it, vi} from 'vitest';

import {ReadCache} from './read-cache';

const FRESH = {freshMs: 1_000};

function setup() {
  let now = 0;
  const clock = {now: () => now};

  return {cache: new ReadCache(clock), advance: (ms: number) => (now += ms)};
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;

  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return {promise, resolve, reject};
}

describe('ReadCache', () => {
  it('serves a stored value while it is fresh, then loads again', async () => {
    const {cache, advance} = setup();
    const load = vi.fn(async () => `v${load.mock.calls.length}`);

    expect(await cache.read('k', load, FRESH)).toBe('v1');
    advance(1_000);
    expect(await cache.read('k', load, FRESH)).toBe('v1');
    advance(1);
    expect(await cache.read('k', load, FRESH)).toBe('v2');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('does not store a failed load', async () => {
    const {cache} = setup();

    await expect(
      cache.read('k', async () => Promise.reject(new Error('down')), FRESH),
    ).rejects.toThrow('down');

    expect(cache.get('k')).toBeUndefined();
    expect(await cache.read('k', async () => 'ok', FRESH)).toBe('ok');
  });

  it('shares one load between callers of the same key', async () => {
    const {cache} = setup();
    const server = deferred<string>();
    const load = vi.fn(() => server.promise);

    const first = cache.read('k', load, FRESH);
    const second = cache.read('k', load, FRESH);

    server.resolve('shared');

    await expect(Promise.all([first, second])).resolves.toEqual([
      'shared',
      'shared',
    ]);

    expect(load).toHaveBeenCalledTimes(1);
  });

  it('cancels a shared load only once every caller has given up', async () => {
    const {cache} = setup();
    let loadSignal: AbortSignal | undefined;

    const load = (signal: AbortSignal) => {
      loadSignal = signal;

      return new Promise<string>(() => undefined);
    };

    const a = new AbortController();
    const b = new AbortController();
    const first = cache.read('k', load, FRESH, a.signal);
    const second = cache.read('k', load, FRESH, b.signal);

    a.abort();
    await expect(first).rejects.toThrow();
    expect(loadSignal?.aborted).toBe(false);

    b.abort();
    await expect(second).rejects.toThrow();
    expect(loadSignal?.aborted).toBe(true);
  });

  it('starts a new load for a read that comes right after every caller of the last one gave up', async () => {
    const {cache} = setup();
    const first = new AbortController();

    const pending = cache.read(
      'k',
      signal =>
        new Promise<string>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
        }),
      FRESH,
      first.signal,
    );

    first.abort();

    const next = cache.read('k', async () => 'fresh', FRESH); // same tick, as a StrictMode remount does

    await expect(pending).rejects.toThrow();
    await expect(next).resolves.toBe('fresh');
  });

  it('keeps the age of an entry when patching it', () => {
    const {cache, advance} = setup();

    cache.set('k', 1, FRESH);
    advance(900);
    cache.updateByPrefix<number>('k', value => value + 1);
    advance(101);

    expect(cache.get('k')).toBeUndefined();
  });

  it('rejects at once when the caller signal is already aborted', async () => {
    const {cache} = setup();
    const load = vi.fn(async () => 'never');

    await expect(
      cache.read('k', load, FRESH, AbortSignal.abort()),
    ).rejects.toThrow();

    expect(load).not.toHaveBeenCalled();
  });

  it('does not let a load that started before a change of its key store its result', async () => {
    const {cache} = setup();
    const stale = deferred<string>();
    const pending = cache.read('k', () => stale.promise, FRESH);

    cache.set('k', 'written', FRESH);
    stale.resolve('stale');

    await expect(pending).resolves.toBe('written');
    expect(cache.get('k')).toBe('written');
  });

  it('starts a new load after a change instead of joining the one already running', async () => {
    const {cache} = setup();
    const stale = deferred<string>();

    void cache.read('k', () => stale.promise, FRESH);

    cache.clear('k');

    const fresh = vi.fn(async () => 'fresh');

    await expect(cache.read('k', fresh, FRESH)).resolves.toBe('fresh');
    expect(fresh).toHaveBeenCalledTimes(1);
    stale.resolve('stale');
    await Promise.resolve();
    expect(cache.get('k')).toBe('fresh');
  });

  it('updates only the stored entries under a prefix', () => {
    const {cache} = setup();

    cache.set('a:1', 1, FRESH);
    cache.set('a:2', 2, FRESH);
    cache.set('b:1', 10, FRESH);

    cache.updateByPrefix<number>('missing', value => value + 100);
    cache.updateByPrefix<number>('a:', value => value * 2);

    expect([
      cache.get('a:1'),
      cache.get('a:2'),
      cache.get('b:1'),
      cache.get('missing'),
    ]).toEqual([2, 4, 10, undefined]);
  });

  it('does not revive a stale entry when updating it', () => {
    const {cache, advance} = setup();

    cache.set('k', 1, FRESH);
    advance(1_001);

    cache.updateByPrefix<number>('k', value => value + 1);
    expect(cache.get('k')).toBeUndefined();
  });

  it('stops a running load under a prefix from storing what it read before an update', async () => {
    const {cache} = setup();
    const stale = deferred<number>();

    const load = vi
      .fn<() => Promise<number>>()
      .mockReturnValueOnce(stale.promise)
      .mockResolvedValue(2);

    const pending = cache.read('a:2', load, FRESH);

    cache.updateByPrefix<number>('a:', value => value);
    stale.resolve(1);

    await expect(pending).resolves.toBe(2);
    expect(cache.get('a:2')).toBe(2);
  });

  it('clears every entry under a prefix and keeps the rest', () => {
    const {cache} = setup();

    cache.set('a:1', 1, FRESH);
    cache.set('a:2', 2, FRESH);
    cache.set('b:1', 3, FRESH);

    cache.clear('a:');

    expect([cache.get('a:1'), cache.get('a:2'), cache.get('b:1')]).toEqual([
      undefined,
      undefined,
      3,
    ]);
  });
});
