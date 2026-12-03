/** Transport-level failures; modules map these to their own domain errors. */
export type PlatformApiErrorCode =
  | 'HTTP_ERROR'
  | 'NETWORK_ERROR'
  | 'RESPONSE_PARSE_ERROR'
  | 'TIMEOUT'

interface PlatformApiErrorOptions {
  method: string
  path: string
  code: PlatformApiErrorCode
  retryable: boolean
  status?: number
  requestId?: string | null
  retryAfterMs?: number
  payload?: unknown
  cause?: unknown
}

export class PlatformApiError extends Error {
  readonly method: string
  readonly path: string
  readonly code: PlatformApiErrorCode
  readonly retryable: boolean
  readonly status?: number
  readonly requestId?: string | null
  readonly retryAfterMs?: number
  readonly payload?: unknown

  constructor(message: string, options: PlatformApiErrorOptions) {
    super(message, { cause: options.cause })
    this.name = new.target.name
    this.method = options.method
    this.path = options.path
    this.code = options.code
    this.retryable = options.retryable
    this.status = options.status
    this.requestId = options.requestId
    this.retryAfterMs = options.retryAfterMs
    this.payload = options.payload
  }
}

export class PlatformApiResponseParseError extends PlatformApiError {
  constructor(message: string, options: Omit<PlatformApiErrorOptions, 'code' | 'retryable'>) {
    super(message, {
      ...options,
      code: 'RESPONSE_PARSE_ERROR',
      retryable: false,
    })
  }
}

export function isPlatformApiError(error: unknown): error is PlatformApiError {
  return error instanceof PlatformApiError
}
