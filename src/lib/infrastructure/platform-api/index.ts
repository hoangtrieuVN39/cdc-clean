// Generic Platform transport only; feature policy belongs to the owning module.
export {
  PlatformApiError,
  PlatformApiResponseParseError,
  isPlatformApiError,
} from './platform-api-error'
export {
  createPlatformApiClient,
  DEFAULT_READ_DEFAULTS,
  DEFAULT_WRITE_DEFAULTS,
  type CreatePlatformApiClientOptions,
  type PlatformRequestDefaults,
} from './platform-api-client'
export type {
  PlatformApiClient,
  PlatformApiResult,
  PlatformHttpMethod,
  PlatformQueryValue,
  PlatformRequestOptions,
  PlatformResponseType,
  PlatformRetryOptions,
} from './platform-api-types'
