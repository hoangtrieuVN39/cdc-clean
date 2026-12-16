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

describe('EventEmitter during delivery', () => {
  it('skips a listener that an earlier listener unsubscribed in the same delivery', () => {
    const emitter = new EventEmitter<string>()
    const later = vi.fn()
    let unsubscribeLater = () => {}
    emitter.subscribe('a', () => unsubscribeLater())
    unsubscribeLater = emitter.subscribe('a', later)

    emitter.emit('a', 'HELLO')

    expect(later).not.toHaveBeenCalled()
  })

  it('does not deliver the running event to a function subscribed again after it unsubscribed', () => {
    const emitter = new EventEmitter<string>()
    const calls: string[] = []
    const listener = vi.fn((event: string) => calls.push(event))
    let unsubscribe = () => {}
    emitter.subscribe('a', () => {
      unsubscribe()
      emitter.subscribe('a', listener)
    })
    unsubscribe = emitter.subscribe('a', listener)

    emitter.emit('a', 'FIRST')
    expect(calls).toEqual([])

    emitter.emit('a', 'SECOND')
    expect(calls).toEqual(['SECOND'])
  })

  it('lets a stale unsubscribe leave a newer subscription of the same function alone', () => {
    const emitter = new EventEmitter<string>()
    const listener = vi.fn()
    const unsubscribeOld = emitter.subscribe('a', listener)
    unsubscribeOld()
    emitter.subscribe('a', listener)

    unsubscribeOld()
    emitter.emit('a', 'HELLO')

    expect(listener).toHaveBeenCalledTimes(1)
  })
})
