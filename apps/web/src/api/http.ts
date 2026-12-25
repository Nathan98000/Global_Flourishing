// The two ways this app fetches JSON, and nothing else.
//
// Static files are same-origin and immutable per deployment; the SPA
// fallback means a *missing* file comes back 200 text/html, so "is JSON"
// is part of the miss check (ADR-0009). API calls go cross-origin to
// `${API_BASE_URL}` and turn HTTP failures into typed ApiErrors. Neither
// ever appends cache-busting parameters — the browser cache, the edge
// cache and the API's request-keyed ETag all depend on stable URLs.
//
// API calls are fetched with `cache: 'no-cache'`: the URL carries no
// data_version, so a stored response is reused only after an
// If-None-Match round trip (a 304 when the data version is unchanged).
// That also covers entries a browser stored under the API's old fixed
// max-age. The static tier is served with revalidation and stays as is.
//
// The live service sleeps when nobody asks it anything (ADR-0036), and a
// request that finds it waking gets the host's own error page: a 502 no
// other origin may read, so a network failure here. `fetchApiJson` tries
// again while it wakes; an answer of the service's own, an error
// included, is never asked for twice.

import { API_WAKE_DELAYS_MS, HAS_LIVE_SERVICE } from '../config'
import { ApiError, NetworkError, errorFromResponse } from './errors'

export const STATIC_MISS = Symbol('static-miss')

function looksLikeJson(response: Response): boolean {
  return (response.headers.get('content-type') ?? '').includes('json')
}

/** Fetch a static-tier file; `STATIC_MISS` when the tier doesn't have it. */
export async function fetchStaticJson<T>(url: string): Promise<T | typeof STATIC_MISS> {
  let response: Response
  try {
    response = await fetch(url)
  } catch {
    // No static tier at all (dev server without fixtures, file blocked):
    // treat as a miss and let the API answer.
    return STATIC_MISS
  }
  if (!response.ok || !looksLikeJson(response)) return STATIC_MISS
  try {
    return (await response.json()) as T
  } catch {
    return STATIC_MISS
  }
}

/** Ask the live service once; throws ApiError for HTTP failures, NetworkError otherwise. */
export async function askApiOnce<T>(url: string): Promise<T> {
  if (!HAS_LIVE_SERVICE) throw new NetworkError('this site has no live data service')
  let response: Response
  try {
    response = await fetch(url, { cache: 'no-cache' })
  } catch (cause) {
    throw new NetworkError(cause)
  }
  if (!response.ok) throw await errorFromResponse(response)
  return (await response.json()) as T
}

/** Nothing of the service's own came back: it is asleep, waking or gone. */
function notReached(error: unknown): boolean {
  return (
    error instanceof NetworkError ||
    (error instanceof ApiError && (error.status === 502 || error.status === 504))
  )
}

/** The service was waited for in full and never answered: from then on a
 * request asks once, so a real outage is waited out only once a visit. */
let waitedInVain = false

/** Fetch an API endpoint, waiting for a sleeping service to wake. */
export async function fetchApiJson<T>(url: string): Promise<T> {
  const delays = HAS_LIVE_SERVICE && !waitedInVain ? API_WAKE_DELAYS_MS : []
  for (let attempt = 0; ; attempt += 1) {
    try {
      const answer = await askApiOnce<T>(url)
      waitedInVain = false
      return answer
    } catch (error) {
      if (!notReached(error)) throw error
      const delay = delays[attempt]
      if (delay === undefined) {
        waitedInVain = true
        throw error
      }
      await new Promise((resolve) => setTimeout(resolve, delay))
    }
  }
}
