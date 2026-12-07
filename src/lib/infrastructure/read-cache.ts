import type { Clock } from './clock'

/** How long a stored value may answer a read before the next read loads it again. */
export interface ReadPolicy {
  freshMs: number
}

export type CacheLoad<T> = (signal: AbortSignal) => Promise<T>

interface Entry {
  value: unknown
  storedAt: number
  freshMs: number
}

/** A load several callers may be waiting on; it is cancelled once none is left. */
interface Flight {
  promise: Promise<unknown>
  controller: AbortController
  waiters: number
  /** A change under its key came after it started: its result must not be stored. */
  superseded: boolean
}

/**
 * In-memory cache of read results, keyed by string.
 * - `read` answers from a fresh entry, otherwise loads, sharing one load per key between callers.
 * - Any change under a key (`set`, `update`, `updateByPrefix`, `clear`) supersedes the loads running for
 *   it: they no longer store their result and later reads start a new load, so a response that left the
 *   server before a write can never replace what the write cached.
 * - A load every caller gave up on is cancelled and detached at once, so the next read starts afresh.
 * - Failed loads are never stored; a stale entry is dropped instead of served.
 */
export class ReadCache {
  private readonly entries = new Map<string, Entry>()
  private readonly flights = new Map<string, Flight>()

  constructor(private readonly clock: Clock) {}

  /** The stored value while it is fresh. */
  get<T>(key: string): T | undefined {
    return this.freshEntry(key)?.value as T | undefined
  }

  read<T>(key: string, load: CacheLoad<T>, policy: ReadPolicy, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) return Promise.reject(signal.reason)
    const entry = this.freshEntry(key)
    if (entry) return Promise.resolve(entry.value as T)
    const flight = this.flights.get(key) ?? this.startFlight(key, load, policy)
    return this.wait(key, flight, signal) as Promise<T>
  }

  set<T>(key: string, value: T, policy: ReadPolicy): void {
    this.supersede(key)
    this.store(key, value, policy.freshMs, this.clock.now())
  }

  /** Patches a fresh entry, keeping its age; returns false, changing nothing, when there is none. */
  update<T>(key: string, updater: (current: T) => T): boolean {
    this.supersede(key)
    const entry = this.freshEntry(key)
    if (!entry) return false
    this.store(key, updater(entry.value as T), entry.freshMs, entry.storedAt)
    return true
  }

  /** Patches every fresh entry under `prefix`, keeping each one's age. */
  updateByPrefix<T>(prefix: string, updater: (current: T) => T): void {
    this.supersede(prefix)
    for (const key of [...this.entries.keys()]) {
      if (!key.startsWith(prefix)) continue
      const entry = this.freshEntry(key)
      if (entry) this.store(key, updater(entry.value as T), entry.freshMs, entry.storedAt)
    }
  }

  clear(prefix: string): void {
    this.supersede(prefix)
    for (const key of [...this.entries.keys()]) {
      if (key.startsWith(prefix)) this.entries.delete(key)
    }
  }

  private startFlight<T>(key: string, load: CacheLoad<T>, policy: ReadPolicy): Flight {
    const flight: Flight = { promise: Promise.resolve(), controller: new AbortController(), waiters: 0, superseded: false }
    flight.promise = load(flight.controller.signal).then(
      (value) => {
        this.detach(key, flight)
        if (!flight.superseded) this.store(key, value, policy.freshMs, this.clock.now())
        return value
      },
      (error: unknown) => {
        this.detach(key, flight)
        throw error
      },
    )
    // Every waiter gets its own promise; this keeps an abandoned load from being reported as unhandled.
    flight.promise.catch(() => undefined)
    this.flights.set(key, flight)
    return flight
  }

  private wait(key: string, flight: Flight, signal: AbortSignal | undefined): Promise<unknown> {
    flight.waiters += 1
    if (!signal) return flight.promise
    return new Promise((resolve, reject) => {
      const leave = () => {
        flight.waiters -= 1
        if (flight.waiters === 0) {
          this.detach(key, flight)
          flight.controller.abort(signal.reason)
        }
        reject(signal.reason)
      }
      signal.addEventListener('abort', leave, { once: true })
      flight.promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', leave))
    })
  }

  private detach(key: string, flight: Flight): void {
    if (this.flights.get(key) === flight) this.flights.delete(key)
  }

  private supersede(prefix: string): void {
    for (const [key, flight] of [...this.flights]) {
      if (!key.startsWith(prefix)) continue
      flight.superseded = true
      this.flights.delete(key)
    }
  }

  private freshEntry(key: string): Entry | undefined {
    const entry = this.entries.get(key)
    if (entry && this.clock.now() - entry.storedAt > entry.freshMs) {
      this.entries.delete(key)
      return undefined
    }
    return entry
  }

  /** Stores a value and drops entries gone stale, so keys nobody reads again do not pile up. */
  private store(key: string, value: unknown, freshMs: number, storedAt: number): void {
    const now = this.clock.now()
    for (const [other, entry] of this.entries) {
      if (now - entry.storedAt > entry.freshMs) this.entries.delete(other)
    }
    this.entries.set(key, { value, storedAt, freshMs })
  }
}
