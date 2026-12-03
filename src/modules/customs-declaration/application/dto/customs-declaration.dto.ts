import type { GoodsItem } from '../../domain'

export type ReadPolicy = 'cache-first' | 'network-only'

export interface ReadOptions {
  policy?: ReadPolicy
  signal?: AbortSignal
}

export interface GoodsItemPageRequest {
  cursor?: string
  limit?: number
}

export interface GoodsItemPage {
  items: GoodsItem[]
  /** Pass back as `cursor` to load the next page; `null` on the last page. */
  nextCursor: string | null
}

export interface UpdateGoodsItemInput {
  id: string
  itemCode: string | null
  hsCode: string | null
  description: string | null
}

export interface UpdateGoodsItemsRequest {
  expectedRevision: string
  items: UpdateGoodsItemInput[]
}

export interface UpdateGoodsItemsResponse {
  revision: string
}
