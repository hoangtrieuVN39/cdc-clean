/** Wall-clock time in epoch milliseconds. Injected so durations are testable. */
export interface Clock {
  now(): number
}

export class SystemClock implements Clock {
  now(): number {
    return Date.now()
  }
}
