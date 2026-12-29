import type {Clock} from './clock';

export interface ReadPolicy {
  freshMs: number;
}

export type CacheLoad<T> = (signal: AbortSignal) => Promise<T>;

interface Entry {
  value: unknown;
  storedAt: number;
  freshMs: number;
}

interface InFlightLoad {
  promise: Promise<unknown>;
  controller: AbortController;
  waiters: number;
  superseded: boolean;
}

/** Stores fresh read results and shares concurrent loads by key. */
export class ReadCache {
  private readonly entries = new Map<string, Entry>();
  private readonly inFlightLoads = new Map<string, InFlightLoad>();

  constructor(private readonly clock: Clock) {}

  /** Returns a fresh value without starting a load. */
  get<T>(key: string): T | undefined {
    return this.freshEntry(key)?.value as T | undefined;
  }

  /** Returns a fresh value or loads and stores the value for the supplied policy. */
  async read<T>(
    key: string,
    load: CacheLoad<T>,
    policy: ReadPolicy,
    signal?: AbortSignal,
  ): Promise<T> {
    signal?.throwIfAborted();

    const entry = this.freshEntry(key);
    if (entry) {
      return entry.value as T;
    }

    const inFlightLoad =
      this.inFlightLoads.get(key) ?? this.startLoad(key, load, policy);

    const value = (await this.waitForLoad(key, inFlightLoad, signal)) as T;

    // A write superseded the page while the caller was waiting. Read the new page.
    return inFlightLoad.superseded
      ? this.read(key, load, policy, signal)
      : value;
  }

  /** Replaces a key and supersedes an older load for that key. */
  set<T>(key: string, value: T, policy: ReadPolicy): void {
    this.supersedeByPrefix(key);
    this.store(key, value, this.clock.now(), policy.freshMs);
  }

  /** Patches every fresh entry below a prefix while preserving each entry's age. */
  updateByPrefix<T>(prefix: string, updater: (current: T) => T): void {
    this.supersedeByPrefix(prefix);

    for (const key of [...this.entries.keys()]) {
      if (!key.startsWith(prefix)) {
        continue;
      }

      const entry = this.freshEntry(key);
      if (entry) {
        this.store(
          key,
          updater(entry.value as T),
          entry.storedAt,
          entry.freshMs,
        );
      }
    }
  }

  /** Removes every entry and in-flight load below a prefix. */
  clear(prefix: string): void {
    this.supersedeByPrefix(prefix);

    for (const key of [...this.entries.keys()]) {
      if (key.startsWith(prefix)) {
        this.entries.delete(key);
      }
    }
  }

  private startLoad<T>(
    key: string,
    load: CacheLoad<T>,
    policy: ReadPolicy,
  ): InFlightLoad {
    const inFlightLoad: InFlightLoad = {
      promise: Promise.resolve(),
      controller: new AbortController(),
      waiters: 0,
      superseded: false,
    };

    inFlightLoad.promise = load(inFlightLoad.controller.signal).then(
      value => {
        this.detach(key, inFlightLoad);

        if (!inFlightLoad.superseded) {
          this.store(key, value, this.clock.now(), policy.freshMs);
        }

        return value;
      },
      (error: unknown) => {
        this.detach(key, inFlightLoad);

        throw error;
      },
    );

    inFlightLoad.promise.catch(() => undefined);
    this.inFlightLoads.set(key, inFlightLoad);

    return inFlightLoad;
  }

  private waitForLoad(
    key: string,
    inFlightLoad: InFlightLoad,
    signal: AbortSignal | undefined,
  ): Promise<unknown> {
    inFlightLoad.waiters += 1;

    if (!signal) {
      return inFlightLoad.promise;
    }

    return new Promise((resolve, reject) => {
      const onAbort = () => {
        inFlightLoad.waiters -= 1;

        if (inFlightLoad.waiters === 0) {
          inFlightLoad.superseded = true;
          this.detach(key, inFlightLoad);
          inFlightLoad.controller.abort(signal.reason);
        }

        reject(signal.reason);
      };

      signal.addEventListener('abort', onAbort, {once: true});

      inFlightLoad.promise
        .then(resolve, reject)
        .finally(() => signal.removeEventListener('abort', onAbort));
    });
  }

  private detach(key: string, inFlightLoad: InFlightLoad): void {
    if (this.inFlightLoads.get(key) === inFlightLoad) {
      this.inFlightLoads.delete(key);
    }
  }

  private supersedeByPrefix(prefix: string): void {
    for (const [key, inFlightLoad] of [...this.inFlightLoads]) {
      if (!key.startsWith(prefix)) {
        continue;
      }

      inFlightLoad.superseded = true;
      this.inFlightLoads.delete(key);
    }
  }

  private freshEntry(key: string): Entry | undefined {
    const entry = this.entries.get(key);
    if (entry && this.clock.now() - entry.storedAt > entry.freshMs) {
      this.entries.delete(key);

      return undefined;
    }

    return entry;
  }

  private store(
    key: string,
    value: unknown,
    storedAt: number,
    freshMs: number,
  ): void {
    const now = this.clock.now();

    for (const [cachedKey, entry] of this.entries) {
      if (now - entry.storedAt > entry.freshMs) {
        this.entries.delete(cachedKey);
      }
    }

    this.entries.set(key, {value, storedAt, freshMs});
  }
}
