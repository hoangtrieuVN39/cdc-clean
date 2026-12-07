export type EventListener<TEvent> = (event: TEvent) => void

export type ListenerErrorHandler = (error: unknown) => void

/**
 * Rethrows a listener's error outside the emitting call stack: it still reaches the global error
 * handler, but the change that triggered the event is not undone and the other listeners still run.
 */
const rethrowLater: ListenerErrorHandler = (error) => {
  setTimeout(() => {
    throw error
  }, 0)
}

/** Delivers events to the listeners of one topic (for example one record's id). */
export class EventEmitter<TEvent> {
  private readonly listeners = new Map<string, Set<EventListener<TEvent>>>()

  constructor(private readonly onListenerError: ListenerErrorHandler = rethrowLater) {}

  subscribe(topic: string, listener: EventListener<TEvent>): () => void {
    const listeners = this.listeners.get(topic) ?? new Set<EventListener<TEvent>>()
    this.listeners.set(topic, listeners)
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
      if (listeners.size === 0 && this.listeners.get(topic) === listeners) this.listeners.delete(topic)
    }
  }

  /** Calls every listener of `topic` subscribed when the call starts, even when an earlier one throws. */
  emit(topic: string, event: TEvent): void {
    for (const listener of [...(this.listeners.get(topic) ?? [])]) {
      try {
        listener(event)
      } catch (error) {
        this.onListenerError(error)
      }
    }
  }
}
