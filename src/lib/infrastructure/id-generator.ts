/** Opaque unique ids (operation ids, correlation ids). */
export interface IdGenerator {
  next(): string
}

export class CryptoIdGenerator implements IdGenerator {
  next(): string {
    return crypto.randomUUID()
  }
}
