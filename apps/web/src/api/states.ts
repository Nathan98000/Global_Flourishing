// GET /v1/states — US state estimates on the state-calibrated weights
// (Phase 5). The page's own requests are files (flourish_api.static_views,
// ADR-0035); any other goes to the live service. Same envelope as /v1/aggregate (rows grouped by `state`), so
// the charts and the table need nothing new. The API's `adj` (the adjusted
// weight variants) is never asked for: within a state they are the state
// weights times one constant, so no state's figure moves (ADR-0034).

import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { usStatePath, type DomainFilter } from './estimates'
import { useMeta } from './meta'
import { fetchStaticFirst } from './staticFirst'
import type { EstimateResponse, Stat, Wave } from './types'

export interface StatesRequest {
  outcome: string
  wave: Wave
  stat: Stat
  oriented?: boolean
  /** Extra group columns beyond `state` (demographics). */
  by?: readonly string[]
  filters?: readonly DomainFilter[]
}

export function canonicalStatesParams(request: StatesRequest): URLSearchParams {
  const params = new URLSearchParams()
  params.set('outcome', request.outcome)
  params.set('wave', request.wave)
  params.set('stat', request.stat)
  if (request.oriented) params.set('oriented', 'true')
  for (const column of request.by ?? []) params.append('by', column)
  for (const filter of request.filters ?? [])
    for (const value of filter.values) params.append('filter', `${filter.column}:${value}`)
  return params
}

export function canonicalStatesKey(request: StatesRequest): string {
  return canonicalStatesParams(request).toString()
}

/** The file that answers this request, or null when only the live
 * service can. */
export function statesStaticPath(request: StatesRequest): string | null {
  if (request.oriented || request.by?.length || request.filters?.length) return null
  return usStatePath(request, 'by-state')
}

export async function fetchStates(
  request: StatesRequest,
  dataVersion: string | null = null,
): Promise<EstimateResponse> {
  const { response } = await fetchStaticFirst(
    statesStaticPath(request),
    `/v1/states?${canonicalStatesParams(request).toString()}`,
    dataVersion,
  )
  return response
}

export function useStates(request: StatesRequest | null) {
  const meta = useMeta()
  const dataVersion = meta.data?.meta.data_version ?? null
  return useQuery({
    queryKey: ['states', dataVersion, request === null ? 'none' : canonicalStatesKey(request)],
    enabled: request !== null,
    placeholderData: keepPreviousData,
    queryFn: () => {
      if (request === null) throw new Error('states query ran before its inputs')
      return fetchStates(request, dataVersion)
    },
  })
}
