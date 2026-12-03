import { describe, expect, it, vi } from 'vitest'

import { createPlatformApiClient } from './platform-api-client'
import { PlatformApiError, PlatformApiResponseParseError } from './platform-api-error'

const jsonResponse = (status: number, body: unknown, headers?: HeadersInit) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })

describe('createPlatformApiClient', () => {
  it('retries 5xx responses as declared and returns network result', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(503, { code: 'UNAVAILABLE' }))
      .mockResolvedValueOnce(jsonResponse(200, { ok: true }))
    const client = createPlatformApiClient({ basePath: 'https://platform.test', fetchImpl })

    const result = await client.get<{ ok: boolean }>('/x', { retry: { retries: 1, delayMs: 0 } })
    expect(result).toMatchObject({ data: { ok: true }, status: 200 })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('never retries 4xx or requests without a retry policy', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(409, { code: 'REVISION_CONFLICT' }))
    const client = createPlatformApiClient({ basePath: 'https://platform.test', fetchImpl })

    await expect(client.get('/x', { retry: { retries: 2, delayMs: 0 } })).rejects.toBeInstanceOf(PlatformApiError)
    await expect(client.post('/x', { body: {} })).rejects.toMatchObject({
      code: 'HTTP_ERROR',
      status: 409,
      retryable: false,
      payload: { code: 'REVISION_CONFLICT' },
    })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('retries GET by the read defaults but never retries writes by default', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(503, { code: 'UNAVAILABLE' }))
    const client = createPlatformApiClient({
      basePath: 'https://platform.test',
      fetchImpl,
      readDefaults: { retry: { retries: 2, delayMs: 0 } },
    })

    await expect(client.get('/x')).rejects.toMatchObject({ status: 503 })
    expect(fetchImpl).toHaveBeenCalledTimes(3)

    fetchImpl.mockClear()
    await expect(client.put('/x', { body: {} })).rejects.toMatchObject({ status: 503 })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('lets a request override the defaults', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(503, { code: 'UNAVAILABLE' }))
    const client = createPlatformApiClient({
      basePath: 'https://platform.test',
      fetchImpl,
      readDefaults: { retry: { retries: 2, delayMs: 0 } },
    })

    await expect(client.get('/x', { retry: false })).rejects.toMatchObject({ status: 503 })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('times out by the defaults', async () => {
    const fetchImpl = vi.fn(
      (_input: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        }),
    )
    const client = createPlatformApiClient({
      basePath: 'https://platform.test',
      fetchImpl,
      readDefaults: { retry: false, timeoutMs: 10 },
    })

    await expect(client.get('/x')).rejects.toMatchObject({ code: 'TIMEOUT' })
  })

  it('throws PlatformApiResponseParseError on non-JSON body', async () => {
    const fetchImpl = vi.fn(async () => new Response('<html>oops</html>', { status: 200 }))
    const client = createPlatformApiClient({ basePath: 'https://platform.test', fetchImpl })

    await expect(client.get('/x')).rejects.toBeInstanceOf(PlatformApiResponseParseError)
  })

  it('shares one fetch between concurrent GETs without a signal and never keeps a finished response', async () => {
    let version = 0
    const fetchImpl = vi.fn(async () => jsonResponse(200, { version: ++version }))
    const client = createPlatformApiClient({ basePath: 'https://platform.test', fetchImpl })

    const [a, b] = await Promise.all([client.get('/x'), client.get('/x')])
    expect(a.data).toEqual({ version: 1 })
    expect(b.data).toEqual({ version: 1 })
    expect(fetchImpl).toHaveBeenCalledTimes(1)

    await expect(client.get('/x')).resolves.toMatchObject({ data: { version: 2 } })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('gives every GET that carries its own signal its own fetch', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, {}))
    const client = createPlatformApiClient({ basePath: 'https://platform.test', fetchImpl })

    await Promise.all([
      client.get('/x', { signal: new AbortController().signal }),
      client.get('/x', { signal: new AbortController().signal }),
    ])
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('stops waiting to retry as soon as the caller aborts', async () => {
    vi.useFakeTimers()
    try {
      const fetchImpl = vi.fn(async () => jsonResponse(503, {}))
      const client = createPlatformApiClient({ basePath: 'https://platform.test', fetchImpl })
      const caller = new AbortController()
      const outcome = client
        .get('/x', { signal: caller.signal, retry: { retries: 2, delayMs: 4_000 } })
        .catch((error: unknown) => error)

      await vi.advanceTimersByTimeAsync(1)
      caller.abort()
      await vi.advanceTimersByTimeAsync(1)

      await expect(outcome).resolves.toMatchObject({ name: 'AbortError' })
      expect(fetchImpl).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('gives up instead of waiting out a Retry-After longer than it is willing to wait', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(503, {}, { 'retry-after': '600' }))
    const client = createPlatformApiClient({ basePath: 'https://platform.test', fetchImpl })

    await expect(client.get('/x', { retry: { retries: 2, delayMs: 0 } })).rejects.toMatchObject({
      status: 503,
      retryAfterMs: 600_000,
    })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('still honours a short Retry-After', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(429, {}, { 'retry-after': '0' }))
      .mockResolvedValueOnce(jsonResponse(200, { ok: true }))
    const client = createPlatformApiClient({ basePath: 'https://platform.test', fetchImpl })

    await expect(client.get('/x', { retry: { retries: 1, delayMs: 0 } })).resolves.toMatchObject({ data: { ok: true } })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })
})
