// Static first (ADR-0009): a request the exporters precomputed is a file
// on the app's own origin; a miss, or a request with no file, goes to the
// live service. Every estimate the app shows is fetched here — by country
// (estimates.ts), change (change.ts) and the US states (states.ts, the
// two pages ADR-0035 turned into files) — and each caller learns which
// tier answered. Misses are cached per (data_version, path), so they
// cost one round trip, not one per render.

import { API_BASE_URL, STATIC_BASE_URL } from '../config'
import { STATIC_MISS, fetchApiJson, fetchStaticJson } from './http'
import type { Tier } from './meta'
import type { EstimateResponse } from './types'

export interface EstimatesResult {
  response: EstimateResponse
  source: Tier
}

const negativeCache = new Set<string>()

/** Test hook: forget which static paths have missed. */
export function resetNegativePathCache(): void {
  negativeCache.clear()
}

/** The file at `path` (null: the request has none), else the live
 * service's answer at `apiPath`. */
export async function fetchStaticFirst(
  path: string | null,
  apiPath: string,
  dataVersion: string | null,
): Promise<EstimatesResult> {
  if (path !== null) {
    const missKey = `${dataVersion ?? 'unknown'}:${path}`
    if (!negativeCache.has(missKey)) {
      const hit = await fetchStaticJson<EstimateResponse>(`${STATIC_BASE_URL}/${path}`)
      if (hit !== STATIC_MISS) return { response: hit, source: 'static' }
      negativeCache.add(missKey)
    }
  }
  const response = await fetchApiJson<EstimateResponse>(`${API_BASE_URL}${apiPath}`)
  return { response, source: 'api' }
}
