import { afterEach, describe, expect, it, vi } from 'vitest'
import { OfflineError } from '@shared/sync/engine'
import { AUTH_TIMEOUT, REQUEST_TIMEOUT, SupabaseSync, withTimeout, type SessionStore } from '@shared/sync/supabase'

/** A server that accepts the connection and never answers. */
const silent = (): Promise<Response> => new Promise(() => {})

/** An answer whose body stops after its first few bytes. */
const stalledAnswer = (headers?: HeadersInit): Response =>
  new Response(new ReadableStream({ start: (controller) => controller.enqueue(new TextEncoder().encode('{"rec')) }), { status: 200, headers })

function memoryStore(): SessionStore {
  const values = new Map<string, string>()
  return { get: (k) => values.get(k) ?? null, set: (k, v) => void values.set(k, v), remove: (k) => void values.delete(k) }
}

/** Resolves with the error's name, or "answered"; `settled` says whether it has yet. */
function watch(request: Promise<unknown>) {
  const state = { settled: false }
  const outcome = request.then(
    () => 'answered',
    (error: Error) => error.name
  )
  void outcome.finally(() => (state.settled = true))
  return { state, outcome }
}

describe('request timeouts', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('hands back a redirect a page can’t look into as it is', async () => {
    const redirect = { type: 'opaqueredirect', status: 0, body: null, headers: new Headers() } as Response
    expect(await withTimeout(async () => redirect)('http://sync.test/auth/v1/authorize')).toBe(redirect)
  })

  it('gives up on a sync request after 20 s, and cancels it', async () => {
    vi.useFakeTimers()
    let signal: AbortSignal | undefined
    const fetch = withTimeout((_input, init) => {
      signal = init?.signal ?? undefined
      return silent()
    })
    const { state, outcome } = watch(fetch('http://sync.test/rest/v1/rpc/sync_push', { method: 'POST' }))
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT - 1)
    expect(state.settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(await outcome).toBe('AbortError')
    expect(signal?.aborted).toBe(true)
  })

  it('gives up on sign-in after 10 s', async () => {
    vi.useFakeTimers()
    const { state, outcome } = watch(withTimeout(silent)('http://sync.test/auth/v1/otp', { method: 'POST' }))
    await vi.advanceTimersByTimeAsync(AUTH_TIMEOUT - 1)
    expect(state.settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(await outcome).toBe('AbortError')
  })

  it('covers a response that stalls halfway through its body', async () => {
    vi.useFakeTimers()
    const { outcome } = watch(withTimeout(async () => stalledAnswer())('http://sync.test/rest/v1/rpc/sync_pull'))
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT)
    expect(await outcome).toBe('AbortError')
  })

  it('gives a big push the time to upload at 32 kbps', async () => {
    vi.useFakeTimers()
    const push = withTimeout(silent)('http://sync.test/rest/v1/rpc/sync_push', { method: 'POST', body: 'x'.repeat(150_000) })
    const { state, outcome } = watch(push)
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT + 37_499)
    expect(state.settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(await outcome).toBe('AbortError')
  })

  it('gives an answer its own window once it starts, as long as its length needs', async () => {
    vi.useFakeTimers()
    // Starts just inside the request's deadline, declares 80 KB, then stalls.
    const late = (): Promise<Response> =>
      new Promise((resolve) => setTimeout(() => resolve(stalledAnswer({ 'Content-Length': '80000' })), REQUEST_TIMEOUT - 1))
    const { state, outcome } = watch(withTimeout(late)('http://sync.test/rest/v1/rpc/sync_pull', { method: 'POST' }))
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT - 1 + REQUEST_TIMEOUT + 19_999)
    expect(state.settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(await outcome).toBe('AbortError')
  })

  it('passes answers through unchanged', async () => {
    const fetch = withTimeout(async (input) =>
      String(input).endsWith('/empty')
        ? new Response(null, { status: 204 })
        : new Response('{"ok":true}', { status: 201, statusText: 'Created', headers: { 'Content-Range': '0-1/2' } })
    )
    const response = await fetch('http://sync.test/rest/v1/rpc/sync_push')
    expect([response.status, response.statusText, response.headers.get('content-range')]).toEqual([201, 'Created', '0-1/2'])
    expect(await response.json()).toEqual({ ok: true })
    expect((await fetch('http://sync.test/empty')).status).toBe(204)
  })

  it('follows the caller’s own signal too', async () => {
    const controller = new AbortController()
    const { outcome } = watch(withTimeout(silent)('http://sync.test/rest/v1/items', { signal: controller.signal }))
    controller.abort()
    expect(await outcome).toBe('AbortError')
  })

  it('reports a hung push as offline, and a hung sign-in as unreachable', async () => {
    vi.useFakeTimers()
    const client = new SupabaseSync({ url: 'http://sync.test', key: 'key', fetch: silent }, memoryStore())
    const push = client.push([]).catch((error: Error) => error)
    const send = client.sendCode('me@example.com').catch((error: Error) => error)
    // Step the clock until both calls have given up, rather than once past the deadline: a
    // retry can arm a fresh one beyond it (and the push's small body adds a few milliseconds
    // to its own), which would leave the timer that ends the call still waiting.
    const settled = Promise.all([push, send])
    let given = false
    void settled.then(() => { given = true })
    for (let step = 0; step < 10 && !given; step++) {
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT + 1_000)
    }
    const [pushed, sent] = await settled
    expect(pushed).toBeInstanceOf(OfflineError)
    expect(sent).toBeInstanceOf(OfflineError)
    expect((sent as Error).message).toBe('Can’t reach the sync server. Check your connection.')
  })

  it('reports an expired token that can’t be refreshed as offline, and sends nothing signed out', async () => {
    vi.useFakeTimers()
    const store = memoryStore()
    const expired = Math.floor(Date.now() / 1000) - 60
    store.set('session', JSON.stringify({ access_token: 'old', refresh_token: 'refresh', expires_at: expired, expires_in: 3600, token_type: 'bearer', user: { id: 'u' } }))
    const sent: string[] = []
    const client = new SupabaseSync(
      {
        url: 'http://sync.test',
        key: 'key',
        fetch: async (input) => {
          const url = String(input)
          sent.push(url)
          if (url.includes('/auth/v1/')) throw new TypeError('fetch failed')
          return new Response('{"message":"permission denied for function sync_pull","code":"42501"}', { status: 401 })
        }
      },
      store
    )
    const calls = Promise.all([client.push([]), client.pull(0, 100), client.pullDates('2026-01-01', '2026-01-02')].map((call) => call.catch((error: Error) => error)))
    let given = false
    void calls.then(() => { given = true })
    for (let step = 0; step < 10 && !given; step++) await vi.advanceTimersByTimeAsync(10_000)
    for (const outcome of await calls) expect(outcome).toBeInstanceOf(OfflineError)
    expect(sent.filter((url) => url.includes('/rest/v1/'))).toEqual([])
    // The session is kept for when the connection returns.
    expect(store.get('session')).not.toBeNull()
  })
})
