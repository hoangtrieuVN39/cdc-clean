import type { CustomsDeclaration, GoodsItem } from '../../domain'
import type { GoodsItemPage, GoodsItemPageRequest, ReadPolicy } from '../dto/customs-declaration.dto'
import type { CustomsDeclarationRepository } from '../ports/customs-declaration.repository'

export interface GoodsItemsSnapshot {
  declaration: CustomsDeclaration | null
  items: GoodsItem[]
  loading: boolean
  error: unknown
  loadingMore: boolean
  loadMoreError: unknown
  hasMore: boolean
}

export interface GoodsItemsReader {
  connect(): () => void
  getSnapshot(): GoodsItemsSnapshot
  subscribe(listener: () => void): () => void
  loadMore(): void
  reload(): void
}

type LoadedPage = { request: GoodsItemPageRequest; page: GoodsItemPage }

export class GoodsItemsReadSession implements GoodsItemsReader {
  private readonly listeners = new Set<() => void>()
  private readonly pages: LoadedPage[] = []
  private controller: AbortController | null = null
  private policy: ReadPolicy = 'cache-first'
  private nextCursor: string | null = null
  private declarationLoading = true
  private goodsLoading = true
  private declarationError: unknown = null
  private goodsError: unknown = null
  private snapshot: GoodsItemsSnapshot = {
    declaration: null, items: [], loading: true, error: null,
    loadingMore: false, loadMoreError: null, hasMore: false,
  }

  constructor(
    private readonly repository: CustomsDeclarationRepository,
    private readonly shipmentId: string,
    private readonly pageSize: number,
  ) {}

  getSnapshot = (): GoodsItemsSnapshot => this.snapshot

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  connect = (): (() => void) => {
    const stopDeclaration = this.repository.subscribeDeclaration(this.shipmentId, () => {
      const declaration = this.repository.getCachedDeclaration(this.shipmentId)
      if (declaration !== this.snapshot.declaration) this.publish({ declaration })
    })
    const stopGoods = this.repository.subscribeGoodsItems(this.shipmentId, (change) => {
      if (change === 'updated') this.refreshLoadedPages()
      else this.restart('network-only', change === 'shipment-invalidated' ? 'network-only' : 'cache-first')
    })
    this.restart('cache-first')
    return () => {
      stopDeclaration()
      stopGoods()
      this.controller?.abort()
      this.controller = null
    }
  }

  reload = (): void => {
    if (this.controller) this.restart('network-only')
  }

  loadMore = (): void => {
    if (!this.controller || this.nextCursor === null || this.goodsLoading || this.snapshot.loadingMore) return
    this.publish({ loadingMore: true, loadMoreError: null })
    void this.readPage(this.controller.signal, this.nextCursor)
  }

  private restart(policy: ReadPolicy, declarationPolicy = policy): void {
    this.controller?.abort()
    const { signal } = this.controller = new AbortController()
    this.policy = policy
    this.pages.length = 0
    this.nextCursor = null
    this.goodsLoading = true
    this.goodsError = null
    this.declarationError = null
    const declaration = this.repository.getCachedDeclaration(this.shipmentId)
    this.declarationLoading = declaration === null
    this.publish({ declaration, items: [], loadingMore: false, loadMoreError: null })
    void this.readDeclaration(declarationPolicy, signal)
    void this.readPage(signal)
  }

  private async readDeclaration(policy: ReadPolicy, signal: AbortSignal): Promise<void> {
    try {
      await this.repository.getDeclaration(this.shipmentId, { policy, signal })
    } catch (error) {
      if (signal.aborted) return
      this.declarationError = error
    }
    if (signal.aborted) return
    this.declarationLoading = false
    this.publish({ declaration: this.repository.getCachedDeclaration(this.shipmentId) })
  }

  private async readPage(signal: AbortSignal, cursor?: string): Promise<void> {
    const request = { cursor, limit: this.pageSize }
    try {
      const result = await this.repository.listGoodsItems(this.shipmentId, request, { policy: this.policy, signal })
      if (signal.aborted) return
      const page = this.repository.getCachedGoodsItems(this.shipmentId, request) ?? result
      this.pages.push({ request, page })
      this.nextCursor = page.nextCursor
      this.goodsLoading = false
      this.publish({ items: cursor === undefined ? page.items : [...this.snapshot.items, ...page.items], loadingMore: false })
    } catch (error) {
      if (signal.aborted) return
      this.goodsLoading = false
      if (cursor === undefined) {
        this.goodsError = error
        this.publish({})
      } else {
        this.publish({ loadingMore: false, loadMoreError: error })
      }
    }
  }

  private refreshLoadedPages(): void {
    let changed = false
    for (const entry of this.pages) {
      const page = this.repository.getCachedGoodsItems(this.shipmentId, entry.request)
      if (page && page !== entry.page) {
        entry.page = page
        changed = true
      }
    }
    if (changed) this.publish({ items: this.pages.flatMap(({ page }) => page.items) })
  }

  private publish(change: Partial<GoodsItemsSnapshot>): void {
    const next = { ...this.snapshot, ...change }
    next.loading = this.goodsLoading || this.declarationLoading
    next.error = this.declarationError ?? this.goodsError
    next.hasMore = this.nextCursor !== null && next.loadMoreError === null
    this.snapshot = next
    for (const listener of this.listeners) listener()
  }
}
