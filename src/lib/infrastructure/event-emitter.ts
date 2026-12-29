/** Receives one event published for a topic. */
type EventListener<TEvent> = (event: TEvent) => void

type ListenerErrorHandler = (error: unknown) => void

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

/** Delivers typed events to listeners grouped by topic. */
export class EventEmitter<TEvent> {
  private readonly subscriptionsByTopic = new Map<string, Set<Subscription<TEvent>>>()

  constructor(private readonly onListenerError: ListenerErrorHandler = rethrowLater) {}

  /** Subscribes to a topic and returns an idempotent cleanup function. */
  subscribe(topic: string, listener: EventListener<TEvent>): () => void {
    const subscription: Subscription<TEvent> = { listener, active: true }
    const topicSubscriptions = this.subscriptionsByTopic.get(topic) ?? new Set<Subscription<TEvent>>()
    this.subscriptionsByTopic.set(topic, topicSubscriptions)
    topicSubscriptions.add(subscription)
    return () => {
      subscription.active = false
      topicSubscriptions.delete(subscription)
      if (topicSubscriptions.size === 0 && this.subscriptionsByTopic.get(topic) === topicSubscriptions) {
        this.subscriptionsByTopic.delete(topic)
      }
    }
  }

  /** Delivers an event to the listeners active when delivery begins. */
  emit(topic: string, event: TEvent): void {
    for (const subscription of [...(this.subscriptionsByTopic.get(topic) ?? [])]) {
      if (!subscription.active) {
        continue
      }
      try {
        subscription.listener(event)
      } catch (error) {
        this.onListenerError(error)
      }
    }
  }
}
