import { SystemClock, type Clock } from './clock'
import { notifyListeners, reportListenerError, type ListenerErrorHandler } from './listener-error'

/**
 * - `no-cache`: always load, store nothing.
 * - `fresh-cache`: serve an entry younger than `freshTtlMs`, otherwise load and store.
 * - `stale-while-revalidate`: as `fresh-cache`, but an entry younger than `staleTtlMs` is served at once
 *   while a background load refreshes it.
 */
export type CachePolicy = 'no-cache' | 'fresh-cache' | 'stale-while-revalidate'

export type CacheResultSource = 'network' | 'cache-fresh' | 'cache-stale'

export type CacheListener = () => void

/** `background` is true for a stale-while-revalidate refresh, which no caller waits for and none may cancel. */
export interface CacheLoadContext {
  background: boolean
}

export type CacheLoader<T> = (context: CacheLoadContext) => Promise<T>

const DEFAULT_FRESH_TTL_MS = 15_000
const DEFAULT_STALE_TTL_MS = 120_000

interface CacheEntry {
  value: unknown
  storedAt: number
}

interface Subscription {
  pattern: string
  prefix: boolean
  listener: CacheListener
}

/** A load whose result may still be stored; `superseded` once newer data or an invalidation reaches its key. */
interface PendingLoad {
  key: string
  seq: number
  superseded: boolean
}

export interface CacheOptions {
  policy?: CachePolicy
  freshTtlMs?: number
  staleTtlMs?: number
  dedupe?: boolean
}

export interface CacheRunResult<T> {
  value: T
  source: CacheResultSource
  revalidating?: boolean
}

/** Shared read-through, write-through, reactive subscription & in-flight deduplication capability. */
export interface CacheReadOptions {
  /** Treat an entry older than this as missing. */
  maxAgeMs?: number
}

export interface CacheManager {
  get<T>(key: string, options?: CacheReadOptions): T | undefined
  set<T>(key: string, value: T): void

  update<T>(key: string, updater: (current: T) => T): void
  updateByPrefix<T>(prefix: string, updater: (current: T) => T): void

  subscribe(keyOrPrefix: string, listener: CacheListener, options?: { prefix?: boolean }): () => void

  run<T>(key: string, load: CacheLoader<T>, options?: CacheOptions): Promise<T>
  runWithMeta<T>(key: string, load: CacheLoader<T>, options?: CacheOptions): Promise<CacheRunResult<T>>

  clear(predicate?: (key: string) => boolean): void
  clearInFlight(predicate?: (key: string) => boolean): void
}

export class InMemoryCacheManager implements CacheManager {
  private readonly cache = new Map<string, CacheEntry>()
  private readonly inFlight = new Map<string, Promise<CacheRunResult<unknown>>>()
  private readonly pending = new Set<PendingLoad>()
  private readonly subscriptions = new Set<Subscription>()
  private nextSeq = 0

  constructor(
    private readonly clock: Clock = new SystemClock(),
    private readonly onListenerError: ListenerErrorHandler = reportListenerError,
  ) {}

  get<T>(key: string, options?: CacheReadOptions): T | undefined {
    const entry = this.cache.get(key)
    if (!entry) return undefined
    if (options?.maxAgeMs !== undefined && this.clock.now() - entry.storedAt > options.maxAgeMs) return undefined
    return entry.value as T
  }

  set<T>(key: string, value: T): void {
    this.supersede((pendingKey) => pendingKey === key)
    this.store(key, value)
    this.notify([key])
  }

  update<T>(key: string, updater: (current: T) => T): void {
    this.supersede((pendingKey) => pendingKey === key)
    const entry = this.cache.get(key)
    if (!entry) return
    const next = updater(entry.value as T)
    if (Object.is(next, entry.value)) return
    this.store(key, next)
    this.notify([key])
  }

  updateByPrefix<T>(prefix: string, updater: (current: T) => T): void {
    this.supersede((key) => key.startsWith(prefix))
    const changedKeys: string[] = []
    for (const [key, entry] of this.cache.entries()) {
      if (!key.startsWith(prefix)) continue
      const next = updater(entry.value as T)
      if (!Object.is(next, entry.value)) {
        this.store(key, next)
        changedKeys.push(key)
      }
    }
    if (changedKeys.length > 0) {
      this.notify(changedKeys)
    }
  }

  subscribe(keyOrPrefix: string, listener: CacheListener, options?: { prefix?: boolean }): () => void {
    const subscription: Subscription = {
      pattern: keyOrPrefix,
      prefix: options?.prefix ?? false,
      listener,
    }
    this.subscriptions.add(subscription)
    return () => {
      this.subscriptions.delete(subscription)
    }
  }

  async run<T>(key: string, load: CacheLoader<T>, options?: CacheOptions): Promise<T> {
    const result = await this.runWithMeta(key, load, options)
    return result.value
  }

  runWithMeta<T>(key: string, load: CacheLoader<T>, options: CacheOptions = {}): Promise<CacheRunResult<T>> {
    const policy: CachePolicy = options.policy ?? 'no-cache'
    const cacheEnabled = policy !== 'no-cache'
    const dedupeEnabled = options.dedupe ?? false

    if (cacheEnabled) {
      const entry = this.cache.get(key)
      if (entry) {
        const age = this.clock.now() - entry.storedAt
        const freshTtl = options.freshTtlMs ?? DEFAULT_FRESH_TTL_MS
        const staleTtl = options.staleTtlMs ?? DEFAULT_STALE_TTL_MS

        if (age <= freshTtl) {
          return Promise.resolve({
            value: entry.value as T,
            source: 'cache-fresh',
          })
        }

        if (policy === 'stale-while-revalidate' && age <= staleTtl) {
          this.revalidate(key, load)
          return Promise.resolve({
            value: entry.value as T,
            source: 'cache-stale',
            revalidating: true,
          })
        }

        this.cache.delete(key)
      }
    }

    return this.startLoad(key, () => load({ background: false }), cacheEnabled, dedupeEnabled)
  }

  clear(predicate?: (key: string) => boolean): void {
    const matches = predicate ?? (() => true)
    this.supersede(matches)
    const deleted: string[] = []
    for (const key of this.cache.keys()) {
      if (matches(key)) {
        this.cache.delete(key)
        deleted.push(key)
      }
    }
    if (deleted.length > 0) this.notify(deleted)
  }

  clearInFlight(predicate?: (key: string) => boolean): void {
    if (!predicate) {
      this.inFlight.clear()
      return
    }
    for (const key of this.inFlight.keys()) {
      if (predicate(key)) this.inFlight.delete(key)
    }
  }

  /**
   * Refreshes a stale entry with a load no caller owns, shared by every stale read of the key. A failed
   * refresh keeps the stale entry, so the next read past its fresh TTL simply tries again.
   */
  private revalidate<T>(key: string, load: CacheLoader<T>): void {
    void this.startLoad(key, () => load({ background: true }), true, true).catch(() => undefined)
  }

  private startLoad<T>(
    key: string,
    load: () => Promise<T>,
    cacheEnabled: boolean,
    dedupeEnabled: boolean,
  ): Promise<CacheRunResult<T>> {
    if (dedupeEnabled) {
      const existing = this.inFlight.get(key)
      if (existing) return existing as Promise<CacheRunResult<T>>
    }

    const ticket: PendingLoad = { key, seq: this.nextSeq++, superseded: false }
    if (cacheEnabled) this.pending.add(ticket)

    const pending = load()
      .then((value): CacheRunResult<T> => {
        if (cacheEnabled && !ticket.superseded) {
          this.supersede((pendingKey, seq) => pendingKey === key && seq < ticket.seq)
          this.store(key, value)
          this.notify([key])
        }
        return { value, source: 'network' }
      })
      .finally(() => {
        this.pending.delete(ticket)
        if (dedupeEnabled && this.inFlight.get(key) === pending) {
          this.inFlight.delete(key)
        }
      })

    if (dedupeEnabled) {
      this.inFlight.set(key, pending as Promise<CacheRunResult<unknown>>)
    }

    return pending
  }

  /** Stops pending loads of matching keys from storing what they read before this change. */
  private supersede(matches: (key: string, seq: number) => boolean): void {
    for (const ticket of this.pending) {
      if (matches(ticket.key, ticket.seq)) ticket.superseded = true
    }
  }

  private store(key: string, value: unknown): void {
    this.cache.set(key, { value, storedAt: this.clock.now() })
  }

  private notify(changedKeys: string[]): void {
    const listeners = [...this.subscriptions]
      .filter((subscription) =>
        changedKeys.some((key) => (subscription.prefix ? key.startsWith(subscription.pattern) : key === subscription.pattern)),
      )
      .map((subscription) => subscription.listener)
    notifyListeners(listeners, [], this.onListenerError)
  }
}
