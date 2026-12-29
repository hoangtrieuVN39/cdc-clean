import { isPlatformApiError, type PlatformApiError } from '@/lib/infrastructure/platform-api'
import { isRecord } from '@/lib/validation/json-record'
import { MalformedDataError } from '@/lib/validation/malformed-data.error'
import {
  CustomsDeclarationNotFoundError,
  CustomsDeclarationUnavailableError,
  CustomsDeclarationGoodsLimitExceededError,
  CustomsDeclarationRevisionConflictError,
  CustomsDeclarationValidationError,
} from '../../domain'

/** Platform puts a stable `code` at the top of its error body; `message` is for humans. */
function extractErrorBody(payload: unknown): { code?: string; message?: string } {
  if (!isRecord(payload)) {
    return {}
  }
  return {
    code: typeof payload.code === 'string' ? payload.code : undefined,
    message: typeof payload.message === 'string' ? payload.message : undefined,
  }
}

function fromPlatformApiError(error: PlatformApiError, shipmentId: string): Error {
  const options = { cause: error }

  if (error.code === 'HTTP_ERROR') {
    const { code, message } = extractErrorBody(error.payload)
    if (error.status === 404) {
      return new CustomsDeclarationNotFoundError(shipmentId, options)
    }
    if (error.status === 409 && code === 'REVISION_CONFLICT') {
      return new CustomsDeclarationRevisionConflictError(options)
    }
    if (error.status === 422 && code === 'GOODS_LIMIT_EXCEEDED') {
      return new CustomsDeclarationGoodsLimitExceededError(options)
    }
    if (error.status === 400 || error.status === 422) {
      return new CustomsDeclarationValidationError(message ?? `Platform rejected the request (${error.status})`, options)
    }
    return new CustomsDeclarationUnavailableError(
      message ?? `Platform answered ${error.status}`,
      error.retryable,
      options,
    )
  }

  return new CustomsDeclarationUnavailableError(error.message, error.retryable, options)
}

/**
 * Turns a technical failure into the domain error callers tell apart. An abort is rethrown
 * as is, so a cancelled request is never reported as a failure.
 */
export function toCustomsDeclarationError(error: unknown, shipmentId: string): unknown {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return error
  }
  if (isPlatformApiError(error)) {
    return fromPlatformApiError(error, shipmentId)
  }
  if (error instanceof MalformedDataError) {
    return new CustomsDeclarationUnavailableError(`Platform sent malformed data at "${error.field}"`, false, {
      cause: error,
    })
  }
  return new CustomsDeclarationUnavailableError('Could not reach Platform', true, { cause: error })
}
