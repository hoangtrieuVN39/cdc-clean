import { describe, expect, it, vi } from 'vitest'

import { EventEmitter } from './event-emitter'

describe('EventEmitter', () => {
  it('delivers an event to the listeners of its topic only', () => {
    const emitter = new EventEmitter<string>()
    const a = vi.fn()
    const b = vi.fn()
    emitter.subscribe('a', a)
    emitter.subscribe('b', b)

    emitter.emit('a', 'HELLO')

    expect(a).toHaveBeenCalledWith('HELLO')
    expect(b).not.toHaveBeenCalled()
  })

  it('stops delivering once a listener unsubscribes', () => {
    const emitter = new EventEmitter<string>()
    const listener = vi.fn()
    const unsubscribe = emitter.subscribe('a', listener)

    unsubscribe()
    emitter.emit('a', 'HELLO')

    expect(listener).not.toHaveBeenCalled()
  })

  it('still notifies the other listeners when one throws, and reports the error', () => {
    const onListenerError = vi.fn()
    const emitter = new EventEmitter<string>(onListenerError)
    const failure = new Error('listener broke')
    const after = vi.fn()
    emitter.subscribe('a', () => {
      throw failure
    })
    emitter.subscribe('a', after)

    emitter.emit('a', 'HELLO')

    expect(after).toHaveBeenCalledWith('HELLO')
    expect(onListenerError).toHaveBeenCalledWith(failure)
  })

  it('does not call a listener added while an event is being delivered', () => {
    const emitter = new EventEmitter<string>()
    const late = vi.fn()
    emitter.subscribe('a', () => emitter.subscribe('a', late))

    emitter.emit('a', 'HELLO')

    expect(late).not.toHaveBeenCalled()
  })
})
