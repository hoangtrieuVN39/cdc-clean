import {
  PlatformApiError,
  PlatformApiResponseParseError,
  isPlatformApiError,
} from './platform-api-error'
import type {
  PlatformApiClient,
  PlatformApiResult,
  PlatformHttpMethod,
  PlatformQueryValue,
  PlatformRequestOptions,
  PlatformResponseType,
  PlatformRetryOptions,
} from './platform-api-types'

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

/** Retry and timeout applied when a request does not set its own. */
export interface PlatformRequestDefaults {
  retry?: boolean | PlatformRetryOptions
  timeoutMs?: number
}

/** Technical HTTP behavior shared by feature-owned Platform adapters: transport, retry, timeout, no caching. */
export interface CreatePlatformApiClientOptions {
  basePath?: string
  fetchImpl?: FetchLike
  /** Defaults for GET. */
  readDefaults?: PlatformRequestDefaults
  /** Defaults for POST, PUT, PATCH and DELETE. */
  writeDefaults?: PlatformRequestDefaults
}

interface TimeoutSignal {
  signal?: AbortSignal
  cleanup: () => void
  timedOut: () => boolean
}

const DEFAULT_BASE_PATH = '/api/platform'
const DEFAULT_RETRY_DELAY_MS = 250
/** A retry that would have to wait longer than this is not attempted: the failure is returned instead. */
const MAX_RETRY_DELAY_MS = 5_000
const NULL_BODY_STATUS_CODES = new Set([204, 205, 304])

/** Reads are idempotent, so a network blip or 5xx is retried. */
export const DEFAULT_READ_DEFAULTS: PlatformRequestDefaults = {
  retry: { retries: 2, delayMs: 300 },
  timeoutMs: 15_000,
}

/** Writes are never retried: a timed-out write may still have been applied. */
export const DEFAULT_WRITE_DEFAULTS: PlatformRequestDefaults = {
  retry: false,
  timeoutMs: 30_000,
}

function withDefaults<T>(options: PlatformRequestOptions<T>, defaults: PlatformRequestDefaults): PlatformRequestOptions<T> {
  return {
    ...options,
    retry: options.retry ?? defaults.retry,
    timeoutMs: options.timeoutMs ?? defaults.timeoutMs,
  }
}

function isRetryableStatus(status: number): boolean {
  return status >= 500 || status === 408 || status === 429
}

/** Waits `ms`, or rejects with the signal's reason as soon as it aborts. */
function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason)
      return
    }
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal?.reason)
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function appendQueryValue(search: URLSearchParams, key: string, value: PlatformQueryValue): void {
  if (value === undefined || value === null) return
  if (Array.isArray(value)) {
    value.forEach((item) => appendQueryValue(search, key, item))
    return
  }
  search.append(key, String(value))
}

function normalizeQuery(query: PlatformRequestOptions['query']): URLSearchParams {
  const search = new URLSearchParams()
  if (!query) return search

  if (query instanceof URLSearchParams) {
    query.forEach((value, key) => search.append(key, value))
    return search
  }

  Object.entries(query).forEach(([key, value]) => appendQueryValue(search, key, value))
  return search
}

function withQuery(path: string, query: PlatformRequestOptions['query']): string {
  const [basePath, existingQuery = ''] = path.split('?', 2)
  const search = new URLSearchParams(existingQuery)
  normalizeQuery(query).forEach((value, key) => search.append(key, value))
  const queryString = search.toString()
  return queryString ? `${basePath}?${queryString}` : basePath
}

function joinUrl(basePath: string, path: string): string {
  const trimmedBase = basePath.endsWith('/') ? basePath.slice(0, -1) : basePath
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  return `${trimmedBase}${normalizedPath}`
}

function bodyKey(body: unknown): string {
  if (body === undefined || body === null) return ''
  if (typeof body === 'string') return body
  if (body instanceof URLSearchParams) return body.toString()
  if (body instanceof FormData || body instanceof Blob || body instanceof ArrayBuffer) return '[binary-body]'
  try {
    return JSON.stringify(body)
  } catch {
    return '[unserializable-body]'
  }
}

function requestKey(method: PlatformHttpMethod, path: string, options: PlatformRequestOptions): string {
  return `${method} ${path} ${bodyKey(options.body)}`
}

function retryOptions(retry: PlatformRequestOptions['retry']): Required<PlatformRetryOptions> {
  if (retry === true) return { retries: 1, delayMs: DEFAULT_RETRY_DELAY_MS }
  if (!retry) return { retries: 0, delayMs: DEFAULT_RETRY_DELAY_MS }
  return {
    retries: retry.retries ?? 1,
    delayMs: retry.delayMs ?? DEFAULT_RETRY_DELAY_MS,
  }
}

function parseRetryAfterMs(value: string | null): number | undefined {
  if (!value) return undefined
  const trimmed = value.trim()
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1_000
  return undefined
}

function retryDelayMs(error: unknown, fallbackMs: number): number {
  if (isPlatformApiError(error) && error.retryAfterMs !== undefined) return error.retryAfterMs
  return fallbackMs
}

function buildTimeoutSignal(signal: AbortSignal | undefined, timeoutMs: number | undefined): TimeoutSignal {
  if (!timeoutMs) {
    return { signal, cleanup: () => undefined, timedOut: () => false }
  }

  const controller = new AbortController()
  let timedOut = false
  const timeout = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)

  const abortFromParent = () => controller.abort(signal?.reason)
  if (signal) {
    if (signal.aborted) abortFromParent()
    else signal.addEventListener('abort', abortFromParent, { once: true })
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timeout)
      signal?.removeEventListener('abort', abortFromParent)
    },
    timedOut: () => timedOut,
  }
}

function hasHeaders(headers: Headers): boolean {
  return headers.entries().next().done === false
}

function buildBodyAndHeaders(options: PlatformRequestOptions): { body?: BodyInit; headers?: Headers } {
  const headers = new Headers(options.headers)
  const body = options.body

  if (body === undefined || body === null) {
    return { headers: hasHeaders(headers) ? headers : undefined }
  }

  if (
    typeof body === 'string' ||
    body instanceof FormData ||
    body instanceof Blob ||
    body instanceof ArrayBuffer ||
    body instanceof URLSearchParams
  ) {
    return { body, headers: hasHeaders(headers) ? headers : undefined }
  }

  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  return { body: JSON.stringify(body), headers }
}

async function readErrorPayload(response: Response): Promise<unknown> {
  const contentType = response.headers.get('content-type') ?? ''
  try {
    if (contentType.includes('application/json')) return await response.json()
    return await response.text()
  } catch {
    return undefined
  }
}

async function readResponseData<T>(
  response: Response,
  responseType: PlatformResponseType,
  method: PlatformHttpMethod,
  path: string,
): Promise<T> {
  if (responseType === 'response') return response as T
  if (NULL_BODY_STATUS_CODES.has(response.status)) return undefined as T

  if (responseType === 'text') return (await response.text()) as T
  if (responseType === 'blob') return (await response.blob()) as T
  if (responseType === 'arrayBuffer') return (await response.arrayBuffer()) as T

  const text = await response.text()
  if (!text) return undefined as T
  try {
    return JSON.parse(text) as T
  } catch (cause) {
    throw new PlatformApiResponseParseError('Platform returned a non-JSON response body', {
      method,
      path,
      status: response.status,
      requestId: response.headers.get('x-request-id') ?? response.headers.get('x-req-id'),
      cause,
    })
  }
}

function shouldRetry(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') return false
  if (error instanceof PlatformApiResponseParseError) return false
  if (isPlatformApiError(error)) return error.retryable
  return false
}

export function createPlatformApiClient({
  basePath = DEFAULT_BASE_PATH,
  fetchImpl = (input, init) => fetch(input, init),
  readDefaults = DEFAULT_READ_DEFAULTS,
  writeDefaults = DEFAULT_WRITE_DEFAULTS,
}: CreatePlatformApiClientOptions = {}): PlatformApiClient {
  async function fetchOnce<T>(
    method: PlatformHttpMethod,
    path: string,
    options: PlatformRequestOptions<T>,
  ): Promise<PlatformApiResult<T>> {
    const { body, headers } = buildBodyAndHeaders(options)
    const timeout = buildTimeoutSignal(options.signal, options.timeoutMs)
    const init: RequestInit = {}

    if (method !== 'GET') init.method = method
    if (body !== undefined) init.body = body
    if (headers) init.headers = headers
    if (timeout.signal) init.signal = timeout.signal
    if (options.requestCache) init.cache = options.requestCache

    let transforming = false
    try {
      const response = await fetchImpl(joinUrl(basePath, path), Object.keys(init).length ? init : undefined)
      if (!response.ok) {
        throw new PlatformApiError(`Platform request failed (${response.status})`, {
          method,
          path,
          code: 'HTTP_ERROR',
          status: response.status,
          retryable: isRetryableStatus(response.status),
          requestId: response.headers.get('x-request-id') ?? response.headers.get('x-req-id'),
          retryAfterMs: parseRetryAfterMs(response.headers.get('retry-after')),
          payload: await readErrorPayload(response),
        })
      }

      const rawData = await readResponseData<unknown>(response, options.responseType ?? 'json', method, path)
      transforming = true
      const data = options.transform ? options.transform(rawData) : (rawData as T)
      return {
        data,
        status: response.status,
        headers: response.headers,
      }
    } catch (cause) {
      if (timeout.timedOut()) {
        throw new PlatformApiError('Platform request timed out', {
          method,
          path,
          code: 'TIMEOUT',
          retryable: true,
          cause,
        })
      }

      if (options.signal?.aborted) throw cause
      if (transforming) throw cause
      if (isPlatformApiError(cause)) throw cause
      if (cause instanceof DOMException && cause.name === 'AbortError') throw cause

      throw new PlatformApiError('Could not reach Platform', {
        method,
        path,
        code: 'NETWORK_ERROR',
        retryable: true,
        cause,
      })
    } finally {
      timeout.cleanup()
    }
  }

  async function fetchWithRetry<T>(
    method: PlatformHttpMethod,
    path: string,
    options: PlatformRequestOptions<T>,
  ): Promise<PlatformApiResult<T>> {
    const retry = retryOptions(options.retry)
    let attempt = 0

    while (true) {
      try {
        return await fetchOnce<T>(method, path, options)
      } catch (error) {
        if (attempt >= retry.retries || !shouldRetry(error)) throw error
        const waitMs = retryDelayMs(error, retry.delayMs * (attempt + 1))
        if (waitMs > MAX_RETRY_DELAY_MS) throw error
        attempt += 1
        await delay(waitMs, options.signal)
      }
    }
  }

  /** Requests that identical calls currently share; a request leaves as soon as it settles, so nothing is cached. */
  const inFlight = new Map<string, Promise<PlatformApiResult<unknown>>>()

  function request<T = unknown>(
    method: PlatformHttpMethod,
    path: string,
    requestOptions: PlatformRequestOptions<T> = {},
  ): Promise<PlatformApiResult<T>> {
    const options = withDefaults(requestOptions, method === 'GET' ? readDefaults : writeDefaults)
    const fullPath = withQuery(path, options.query)
    // A shared request cannot honour one caller's signal, so a caller with a signal gets its own.
    const dedupe = options.dedupe ?? (method === 'GET' && !options.signal)
    if (!dedupe) return fetchWithRetry<T>(method, fullPath, options)

    const key = requestKey(method, fullPath, options)
    const existing = inFlight.get(key)
    if (existing) return existing as Promise<PlatformApiResult<T>>

    const pending = fetchWithRetry<T>(method, fullPath, options).finally(() => {
      if (inFlight.get(key) === pending) inFlight.delete(key)
    })
    inFlight.set(key, pending)
    return pending
  }

  return {
    request,
    get: (path, options) => request('GET', path, options),
    post: (path, options) => request('POST', path, options),
    put: (path, options) => request('PUT', path, options),
    patch: (path, options) => request('PATCH', path, options),
    delete: (path, options) => request('DELETE', path, options),
  }
}
