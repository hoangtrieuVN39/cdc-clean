import { useCallback, useEffect, useRef, useState } from 'react'

export interface AsyncValueState<T> {
  value: T | undefined
  /** Nothing to show yet: the first load is running. */
  loading: boolean
  /** The load failed and there is no value; once a value is shown, a failed reload keeps it. */
  error: unknown
  /** The latest reload failure, including when an older value remains visible. */
  reloadError: unknown
  /** Loads again, keeping the value shown until the new one lands. */
  reload: () => void
}

interface ValueState<T> {
  key: string
  value: T | undefined
  running: boolean
  error: unknown
  reloadError: unknown
}

function initialState<T>(key: string): ValueState<T> {
  return { key, value: undefined, running: true, error: null, reloadError: null }
}

/**
 * HOOK: one value loaded through `load`. A new `key` starts over. A newer load replaces an older one,
 * which is cancelled after the newer one has started, so a request the source shares is not cancelled.
 */
export function useAsyncValue<T>(key: string, load: (signal: AbortSignal) => Promise<T>): AsyncValueState<T> {
  const [state, setState] = useState<ValueState<T>>(() => initialState(key))
  const loadRef = useRef(load)
  const run = useRef<AbortController | null>(null)

  useEffect(() => {
    loadRef.current = load
  }, [load])

  const reload = useCallback(() => {
    const controller = new AbortController()
    const previous = run.current
    run.current = controller
    setState((current) => ({ ...current, running: true, error: null, reloadError: null }))

    const pending = loadRef.current(controller.signal)
    previous?.abort()
    pending.then(
      (value) => {
        if (run.current !== controller) return
        run.current = null
        setState((current) => ({ ...current, value, running: false, error: null, reloadError: null }))
      },
      (error: unknown) => {
        if (run.current !== controller) return
        run.current = null
        setState((current) => ({ ...current, running: false, error, reloadError: error }))
      },
    )
  }, [])

  useEffect(() => {
    loadRef.current = load
    setState((current) => (current.key === key && current.value === undefined ? current : initialState(key)))
    reload()
    return () => {
      run.current?.abort()
      run.current = null
    }
    // `load` changes with `key`; reacting to `key` alone keeps a new loader identity from reloading.
  }, [key, reload])

  const current = state.key === key ? state : initialState<T>(key)
  return {
    value: current.value,
    loading: current.value === undefined && current.running,
    error: current.value === undefined ? current.error : null,
    reloadError: current.reloadError,
    reload,
  }
}
