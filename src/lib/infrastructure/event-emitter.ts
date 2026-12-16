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

/** One `subscribe` call; `active` ends with its unsubscribe, even while an event is being delivered. */
interface Subscription<TEvent> {
  readonly listener: EventListener<TEvent>
  active: boolean
}

/** Delivers events to the listeners of one topic (for example one record's id). */
export class EventEmitter<TEvent> {
  private readonly subscriptions = new Map<string, Set<Subscription<TEvent>>>()

  constructor(private readonly onListenerError: ListenerErrorHandler = rethrowLater) {}

  subscribe(topic: string, listener: EventListener<TEvent>): () => void {
    const subscription: Subscription<TEvent> = { listener, active: true }
    const subscriptions = this.subscriptions.get(topic) ?? new Set<Subscription<TEvent>>()
    this.subscriptions.set(topic, subscriptions)
    subscriptions.add(subscription)
    return () => {
      subscription.active = false
      subscriptions.delete(subscription)
      if (subscriptions.size === 0 && this.subscriptions.get(topic) === subscriptions) this.subscriptions.delete(topic)
    }
  }

  /**
   * Calls every listener of `topic` subscribed when the call starts and still subscribed when its turn
   * comes, even when an earlier one throws. A listener that unsubscribes during delivery is skipped; a
   * subscription made during delivery (also of the same function again) hears only later events.
   */
  emit(topic: string, event: TEvent): void {
    for (const subscription of [...(this.subscriptions.get(topic) ?? [])]) {
      if (!subscription.active) continue
      try {
        subscription.listener(event)
      } catch (error) {
        this.onListenerError(error)
      }
    }
  }
}
