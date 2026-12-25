// The Phase 5 fetch layer: /v1/change and /v1/states are API-only,
// their query strings are canonical, the change envelope's row kinds
// narrow by stat, and the warm-up ping is one fire-and-forget request.

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  canonicalChangeKey,
  canonicalChangeParams,
  changeDistributionRows,
  changeRows,
  fetchChange,
  isChangeStat,
  legsPresent,
  transitionRows,
  type ChangeRequest,
} from '../api/change'
import { ApiError } from '../api/errors'
import { canonicalStatesParams, fetchStates } from '../api/states'
import { resetNegativePathCache } from '../api/staticFirst'
import { isStat } from '../api/types'
import { testResponse, testRow } from '../test-utils/fixtures'

afterEach(() => vi.unstubAllGlobals())

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  })
}

const pair: ChangeRequest = { outcome: 'HAPPY', from: 'Y1', to: 'Y2', by: ['country_code'] }

beforeEach(() => resetNegativePathCache())

describe('change requests', () => {
  test('canonical params carry the API names in a stable order', () => {
    expect(canonicalChangeParams(pair).toString()).toBe(
      'outcome=HAPPY&from=Y1&to=Y2&by=country_code',
    )
    expect(
      canonicalChangeParams({
        ...pair,
        outcome: 'BALANCE',
        via: 'MY',
        countries: [1],
        filters: [{ column: 'gender', values: [1] }],
        scope: 'us_state',
        rect: true,
      }).toString(),
    ).toBe(
      'outcome=BALANCE&from=Y1&via=MY&to=Y2&by=country_code&filter=country_code%3A1&filter=gender%3A1&scope=us_state&rect=true',
    )
    // The global scope is the API default and stays out of the string.
    expect(canonicalChangeKey({ ...pair, scope: 'global' })).toBe(canonicalChangeKey(pair))
  })

  test('fetchChange reads the page’s file, and asks /v1/change only when there is none (ADR-0035)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(testResponse([])))
    vi.stubGlobal('fetch', fetchMock)
    await fetchChange(pair)
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      '/data/v1/HAPPY/change/Y1-Y2.json',
    ])
    // A miss falls back, and is not looked for again.
    fetchMock.mockReset()
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(
        url.startsWith('/data/')
          ? new Response('', { status: 404 })
          : jsonResponse(testResponse([])),
      ),
    )
    await fetchChange(pair)
    await fetchChange(pair)
    const calls = fetchMock.mock.calls.map(([url]) => String(url))
    expect(calls).toHaveLength(3)
    expect(calls[1]).toMatch(/\/v1\/change\?outcome=HAPPY&from=Y1&to=Y2&by=country_code$/)
    expect(calls[2]).toBe(calls[1])
    // A request no file answers goes straight to the service.
    fetchMock.mockClear()
    await fetchChange({ ...pair, countries: [22] })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('filter=country_code%3A22')
  })

  test('a 422 surfaces as a validation ApiError with the server messages', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(jsonResponse({ detail: ['HAPPY is not asked at MY'] }, { status: 422 })),
    )
    await expect(fetchChange({ ...pair, from: 'MY' })).rejects.toMatchObject({
      kind: 'validation',
      details: ['HAPPY is not asked at MY'],
    })
    await expect(fetchChange({ ...pair, from: 'MY' })).rejects.toBeInstanceOf(ApiError)
  })
})

describe('change row kinds', () => {
  const rows = [
    testRow({ stat: 'change', estimate: 0.12, leg: 'y1_y2' }),
    testRow({ stat: 'change', estimate: 0.05, leg: 'y1_my' }),
    testRow({ stat: 'change_distribution', level: -1, estimate: 0.2 }),
    testRow({ stat: 'change_distribution', level: 0, estimate: 0.5 }),
    testRow({
      stat: 'transition',
      measure: 'transition_conditional',
      from_level: 1,
      to_level: 2,
      estimate: 0.4,
    }),
    testRow({
      stat: 'transition',
      measure: 'transition_joint',
      from_level: 1,
      to_level: 2,
      estimate: 0.1,
    }),
  ]

  test('ChangeStat is its own union — Stat is not widened', () => {
    expect(isChangeStat('change')).toBe(true)
    expect(isChangeStat('transition')).toBe(true)
    expect(isChangeStat('mean')).toBe(false)
    expect(isStat('change')).toBe(false)
  })

  test('helpers narrow by stat, leg and measure', () => {
    expect(changeRows(rows).map((row) => row.estimate)).toEqual([0.12, 0.05])
    expect(changeRows(rows, 'y1_my').map((row) => row.estimate)).toEqual([0.05])
    expect(changeDistributionRows(rows).map((row) => row.level)).toEqual([-1, 0])
    expect(transitionRows(rows).map((row) => row.estimate)).toEqual([0.4])
    expect(transitionRows(rows, 'transition_joint').map((row) => row.estimate)).toEqual([0.1])
    expect(legsPresent(rows)).toEqual(['y1_my', 'y1_y2'])
  })
})

describe('states requests', () => {
  test('canonical params', () => {
    expect(canonicalStatesParams({ outcome: 'sfi', wave: 'Y1', stat: 'mean' }).toString()).toBe(
      'outcome=sfi&wave=Y1&stat=mean',
    )
  })

  test('fetchStates reads the page’s file, then falls back to /v1/states (ADR-0035)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(testResponse([])))
    vi.stubGlobal('fetch', fetchMock)
    await fetchStates({ outcome: 'sfi', wave: 'Y1', stat: 'quantile' })
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      '/data/v1/sfi/Y1/us_state/quantile_by-state.json',
    ])
    fetchMock.mockReset()
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(
        url.startsWith('/data/')
          ? new Response('', { status: 404 })
          : jsonResponse(testResponse([])),
      ),
    )
    await fetchStates({ outcome: 'sfi', wave: 'Y1', stat: 'mean' })
    expect(String(fetchMock.mock.calls[1]?.[0])).toMatch(
      /\/v1\/states\?outcome=sfi&wave=Y1&stat=mean$/,
    )
  })
})

describe('correlates fetch layer (Phase 6)', () => {
  test('canonical params: API names, stable order, the method only when not Pearson', async () => {
    const { canonicalCorrelatesKey } = await import('../api/correlates')
    expect(
      canonicalCorrelatesKey({
        outcome: 'HAPPY',
        wave: 'Y1',
        by: [],
        countries: [9],
        method: 'pearson',
      }),
    ).toBe('outcome=HAPPY&wave=Y1&filter=country_code%3A9')
    expect(
      canonicalCorrelatesKey({
        outcome: 'sfi',
        wave: 'Y2',
        against: ['LONELY', 'BALANCE'],
        method: 'spearman',
        by: ['country_code'],
        filters: [{ column: 'gender', values: [1] }],
        limit: 10,
      }),
    ).toBe(
      'outcome=sfi&wave=Y2&against=LONELY&against=BALANCE&method=spearman&by=country_code&filter=gender%3A1&limit=10',
    )
  })

  test('All countries is pooled=average, in place of the country filter (ADR-0020)', async () => {
    const { canonicalCorrelatesKey } = await import('../api/correlates')
    const { canonicalPairParams, canonicalTableParams } = await import('../api/correlations')
    expect(canonicalCorrelatesKey({ outcome: 'HAPPY', wave: 'Y1', by: [], pooled: true })).toBe(
      'outcome=HAPPY&wave=Y1&pooled=average',
    )
    expect(
      canonicalPairParams({ y: 'LONELY', x: 'HAPPY', wave: 'Y1', country: 'all' }).toString(),
    ).toBe('y=LONELY&x=HAPPY&wave=Y1&pooled=average')
    expect(
      canonicalTableParams({ vars: ['HAPPY', 'LONELY'], wave: 'Y1', country: 22 }).toString(),
    ).toBe('vars=HAPPY&vars=LONELY&wave=Y1&filter=country_code%3A22')
  })
})
