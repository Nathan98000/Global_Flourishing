// The live service sleeps when nobody asks it anything (ADR-0036): what
// reaches it first may come back as the host's own error page. The site
// waits for it, and calls it offline only after the whole wait.

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { wakeDelays } from '../config'

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })

test('the pauses grow to five seconds apart and add up to the whole wait', () => {
  expect(wakeDelays(3000)).toEqual([1000, 2000])
  expect(wakeDelays(30_000)).toEqual([1000, 2000, 3000, 4000, 5000, 5000, 5000, 5000])
  expect(wakeDelays(1500)).toEqual([1000, 500])
  expect(wakeDelays(0)).toEqual([])
})

describe('a request while the service wakes', () => {
  // Each test starts as a fresh visit, with the wait a release sets.
  async function visit() {
    vi.stubEnv('MODE', 'production')
    vi.stubEnv('VITE_API_BASE_URL', 'https://service.test')
    vi.stubEnv('VITE_API_WAKE_MS', '30000')
    vi.resetModules()
    const http = await import('../api/http')
    const errors = await import('../api/errors')
    return { ...http, ...errors }
  }

  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  test('is asked again until the service answers', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('a 502 no other origin may read'))
      .mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }))
      .mockResolvedValue(json({ rows: [1] }))
    vi.stubGlobal('fetch', fetchMock)
    const { fetchApiJson } = await visit()
    const answer = fetchApiJson('https://service.test/v1/aggregate')
    await vi.advanceTimersByTimeAsync(999)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2001)
    expect(await answer).toEqual({ rows: [1] })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  test('fails after the whole wait, and the next one does not wait again until it is back', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('down'))
    vi.stubGlobal('fetch', fetchMock)
    const { fetchApiJson, NetworkError } = await visit()
    const first = expect(fetchApiJson('https://service.test/a')).rejects.toBeInstanceOf(
      NetworkError,
    )
    await vi.advanceTimersByTimeAsync(30_000)
    await first
    expect(fetchMock).toHaveBeenCalledTimes(9)
    // The outage was waited out once: the next request says so at once.
    await expect(fetchApiJson('https://service.test/b')).rejects.toBeInstanceOf(NetworkError)
    expect(fetchMock).toHaveBeenCalledTimes(10)
    // Back: it answers, and is waited for again the next time it sleeps.
    fetchMock.mockResolvedValueOnce(json({ ok: true }))
    expect(await fetchApiJson('https://service.test/c')).toEqual({ ok: true })
    fetchMock.mockRejectedValueOnce(new TypeError('asleep')).mockResolvedValueOnce(json({ d: 1 }))
    const later = fetchApiJson('https://service.test/d')
    await vi.advanceTimersByTimeAsync(1000)
    expect(await later).toEqual({ d: 1 })
  })

  test.each([422, 429, 500, 503])(
    'an answer of the service’s own is never asked for twice (%i)',
    async (status) => {
      const fetchMock = vi.fn().mockResolvedValue(json({ detail: 'no' }, status))
      vi.stubGlobal('fetch', fetchMock)
      const { fetchApiJson, ApiError } = await visit()
      await expect(fetchApiJson('https://service.test/a')).rejects.toBeInstanceOf(ApiError)
      expect(fetchMock).toHaveBeenCalledTimes(1)
    },
  )
})
