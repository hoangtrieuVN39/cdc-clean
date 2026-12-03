/** Cross-cutting Platform HTTP primitives with no feature semantics. Caching belongs to the owning module. */
export type PlatformHttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export type PlatformResponseType = 'json' | 'text' | 'blob' | 'arrayBuffer' | 'response'

export type PlatformQueryValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | readonly (string | number | boolean | null | undefined)[]

export interface PlatformRetryOptions {
  retries?: number
  delayMs?: number
}

export interface PlatformRequestOptions<T = unknown> {
  query?: URLSearchParams | Record<string, PlatformQueryValue>
  headers?: HeadersInit
  body?: unknown
  signal?: AbortSignal
  requestCache?: RequestCache
  responseType?: PlatformResponseType
  /** Share one in-flight request between identical calls. Defaults to true for a GET without a signal. */
  dedupe?: boolean
  retry?: boolean | PlatformRetryOptions
  timeoutMs?: number
  transform?: (data: unknown) => T
}

export interface PlatformApiResult<T> {
  data: T
  status?: number
  headers?: Headers
}

export interface PlatformApiClient {
  request<T = unknown>(
    method: PlatformHttpMethod,
    path: string,
    options?: PlatformRequestOptions<T>,
  ): Promise<PlatformApiResult<T>>
  get<T = unknown>(path: string, options?: PlatformRequestOptions<T>): Promise<PlatformApiResult<T>>
  post<T = unknown>(path: string, options?: PlatformRequestOptions<T>): Promise<PlatformApiResult<T>>
  put<T = unknown>(path: string, options?: PlatformRequestOptions<T>): Promise<PlatformApiResult<T>>
  patch<T = unknown>(path: string, options?: PlatformRequestOptions<T>): Promise<PlatformApiResult<T>>
  delete<T = unknown>(path: string, options?: PlatformRequestOptions<T>): Promise<PlatformApiResult<T>>
}
