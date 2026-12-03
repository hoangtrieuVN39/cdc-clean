import { createToken } from '@logiup/frontend-core'

import type { Analytics } from '@/lib/infrastructure/analytics'
import type { Clock } from '@/lib/infrastructure/clock'
import type { IdGenerator } from '@/lib/infrastructure/id-generator'
import type { PlatformApiClient } from '@/lib/infrastructure/platform-api'
import type { QueryClient } from '@/lib/infrastructure/query-client'

/** Infrastructure tokens for composition roots, not UI consumers. */
export const QUERY_CLIENT = createToken<QueryClient>('infrastructure.query-client')
export const PLATFORM_API_CLIENT = createToken<PlatformApiClient>('infrastructure.platform-api-client')
export const ANALYTICS = createToken<Analytics>('infrastructure.analytics')
export const CLOCK = createToken<Clock>('infrastructure.clock')
export const ID_GENERATOR = createToken<IdGenerator>('infrastructure.id-generator')
