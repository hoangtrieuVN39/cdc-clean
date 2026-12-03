import { createToken } from '@logiup/frontend-core'

import type { Analytics } from '@/lib/infrastructure/analytics'
import type { CacheManager } from '@/lib/infrastructure/cache-manager'
import type { Clock } from '@/lib/infrastructure/clock'
import type { IdGenerator } from '@/lib/infrastructure/id-generator'
import type { PlatformApiClient } from '@/lib/infrastructure/platform-api'

/** Infrastructure tokens for composition roots, not UI consumers. */
export const CACHE_MANAGER = createToken<CacheManager>('infrastructure.cache-manager')
export const PLATFORM_API_CLIENT = createToken<PlatformApiClient>('infrastructure.platform-api-client')
export const ANALYTICS = createToken<Analytics>('infrastructure.analytics')
export const CLOCK = createToken<Clock>('infrastructure.clock')
export const ID_GENERATOR = createToken<IdGenerator>('infrastructure.id-generator')
