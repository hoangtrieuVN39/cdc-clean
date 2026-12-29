/** No shipment, or no declaration generated for it yet (`SHIPMENT_NOT_FOUND` / `DECLARATION_NOT_FOUND`). */
export class CustomsDeclarationNotFoundError extends Error {
  shipmentId: string

  constructor(shipmentId: string, options?: { cause?: unknown }) {
    super(`Customs declaration for shipment "${shipmentId}" was not found`, options)
    this.name = 'CustomsDeclarationNotFoundError'
    this.shipmentId = shipmentId
  }
}

/** Importing would exceed the number of goods lines a declaration may hold (`GOODS_LIMIT_EXCEEDED`). */
export class CustomsDeclarationGoodsLimitExceededError extends Error {
  constructor(options?: { cause?: unknown }) {
    super('The declaration cannot hold more goods lines', options)
    this.name = 'CustomsDeclarationGoodsLimitExceededError'
  }
}

/** The declaration changed after it was read, so the write was refused: read it again first (`REVISION_CONFLICT`). */
export class CustomsDeclarationRevisionConflictError extends Error {
  constructor(options?: { cause?: unknown }) {
    super('The declaration changed after it was read', options)
    this.name = 'CustomsDeclarationRevisionConflictError'
  }
}

/** The request was rejected as invalid (400, or a 422 with no dedicated error above). */
export class CustomsDeclarationValidationError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'CustomsDeclarationValidationError'
  }
}

/** Platform could not be reached or failed; `retryable` says whether trying again may help. */
export class CustomsDeclarationUnavailableError extends Error {
  retryable: boolean

  constructor(message: string, retryable: boolean, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'CustomsDeclarationUnavailableError'
    this.retryable = retryable
  }
}
