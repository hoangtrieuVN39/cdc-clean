// Generic Platform transport only; feature policy belongs to the owning module.
export {
  PlatformApiError,
  isPlatformApiError,
} from './platform-api-error'
export {
  createPlatformApiClient,
} from './platform-api-client'
export type {
  PlatformApiClient,
  PlatformApiResult,
} from './platform-api-types'
