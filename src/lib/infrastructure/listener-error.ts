export type ListenerErrorHandler = (error: unknown) => void

/**
 * Rethrows a listener's error outside the notifying call stack: it still reaches the global error
 * handler (and error reporting), but the cache write that triggered the notification is not undone.
 */
export const reportListenerError: ListenerErrorHandler = (error) => {
  setTimeout(() => {
    throw error
  }, 0)
}

/** Calls every listener, even when an earlier one throws. */
export function notifyListeners<A extends unknown[]>(
  listeners: Iterable<(...args: A) => void>,
  args: A,
  onError: ListenerErrorHandler,
): void {
  for (const listener of [...listeners]) {
    try {
      listener(...args)
    } catch (error) {
      onError(error)
    }
  }
}
