// Boot data: /data/meta.json first (the app must paint with the API cold,
// down, or data-less — ADR-0009), /v1/meta as fallback. One /health ping
// on mount reports the live tier honestly and wakes a sleeping service
// (ADR-0036) while the visitor reads a static chart.

import { useQuery } from '@tanstack/react-query'
import { API_BASE_URL, API_WAKE_DELAYS_MS, HAS_LIVE_SERVICE, STATIC_BASE_URL } from '../config'
import { STATIC_MISS, askApiOnce, fetchApiJson, fetchStaticJson } from './http'
import type { ApiHealth, Meta } from './types'

export type Tier = 'static' | 'api'

export interface MetaResult {
  meta: Meta
  source: Tier
}

export async function fetchMeta(): Promise<MetaResult> {
  const fromStatic = await fetchStaticJson<Meta>(`${STATIC_BASE_URL}/meta.json`)
  if (fromStatic !== STATIC_MISS) return { meta: fromStatic, source: 'static' }
  const fromApi = await fetchApiJson<Meta>(`${API_BASE_URL}/v1/meta`)
  return { meta: fromApi, source: 'api' }
}

export function useMeta() {
  return useQuery({ queryKey: ['meta'], queryFn: fetchMeta })
}

/** The live service's health, asked again while the service may be waking
 * (API_WAKE_DELAYS_MS) before it counts as offline (H6). The retries are
 * the query's own, so a page can tell a first failure from the last
 * (`failureCount`); every other query keeps the app's `retry: false`. */
export function useHealth() {
  return useQuery({
    queryKey: ['health'],
    queryFn: () => askApiOnce<ApiHealth>(`${API_BASE_URL}/health`),
    retry: HAS_LIVE_SERVICE ? API_WAKE_DELAYS_MS.length : 0,
    retryDelay: (attempt) => API_WAKE_DELAYS_MS[attempt] ?? 0,
  })
}

export type BootState =
  | 'loading'
  | 'waking' // static tier answers; the API has not said yet
  | 'ready' // static tier + live API
  | 'static-only' // static tier answers; the API is unreachable or data-less
  | 'api-only' // no static tier shipped; everything hits the API
  | 'no-data' // neither tier reachable — the shell still renders, honestly

export interface BootStatus {
  state: BootState
  meta: Meta | null
  metaSource: Tier | null
  health: ApiHealth | null
  apiReachable: boolean
  apiHasData: boolean
}

export function useBootStatus(): BootStatus {
  const meta = useMeta()
  const health = useHealth()
  const apiReachable = health.isSuccess
  const apiHasData = health.isSuccess && health.data.data === 'ok'
  let state: BootState = 'loading'
  if (meta.isSuccess) {
    if (meta.data.source === 'api') state = 'api-only'
    else if (health.isPending) state = 'waking'
    else state = apiHasData ? 'ready' : 'static-only'
  } else if (meta.isError) {
    // fetchMeta already fell back static → API, so this is both tiers.
    state = 'no-data'
  }
  return {
    state,
    meta: meta.data?.meta ?? null,
    metaSource: meta.data?.source ?? null,
    health: health.data ?? null,
    apiReachable,
    apiHasData,
  }
}
