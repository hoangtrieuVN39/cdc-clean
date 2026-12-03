/**
 * Outcome of an operation that can fail: either a value or an error, never both.
 * Narrow on `status` (or with `isSuccess`) to reach `result` / `error`.
 */
export type Result<T, E = unknown> =
    | { readonly status: 'success'; readonly result: T }
    | { readonly status: 'failed'; readonly error: E }

export function isSuccess<T, E>(result: Result<T, E>): result is Extract<Result<T, E>, { status: 'success' }> {
    return result.status === 'success'
}
