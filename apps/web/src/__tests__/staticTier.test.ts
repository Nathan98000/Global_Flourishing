// Against the real exporter's bytes (make web-fixtures): the client's
// path computation mirrors the exporter's file naming, the catalog tier
// parses as the generated types, and the client-side CSV fallback
// matches a real /v1/export.csv response for the same query.

import { describe, expect, test } from 'vitest'
import { changeStaticPath } from '../api/change'
import { staticPathFor } from '../api/estimates'
import { statesStaticPath } from '../api/states'
import type { EstimateResponse, Meta, Stat, VariableList, Wave } from '../api/types'
import { csvLabels, responseToCsv } from '../export/csv'
import { changeRequest, parseChangeSearch, parseStatesSearch, statesRequest } from '../state/search'
import { fixtureTierPresent, readFixtureJson, readFixtureText } from '../test-utils/staticTier'

interface IndexFile {
  data_version: string
  catalog_files: string[]
  files: {
    path: string
    outcome: string
    wave?: string
    stat?: string
    by?: string[]
    kind?: string
    waves?: string[]
  }[]
}

if (!fixtureTierPresent()) {
  throw new Error('fixture tier missing — run `make web-fixtures` before vitest')
}

const meta = readFixtureJson<Meta>('meta.json')
const variables = readFixtureJson<VariableList>('variables.json')
const index = readFixtureJson<IndexFile>('index.json')
const byName = new Map(variables.variables.map((variable) => [variable.name, variable]))

describe('the catalog tier', () => {
  test('meta.json has everything the app boots from, minus git_sha', () => {
    expect(meta.data_version).toBe('synthetic.0.0.1')
    expect(meta.countries.length).toBeGreaterThan(0)
    expect(meta.breakdowns).toContain('country_code')
    expect(meta.breakdown_labels['gender']?.levels[0]).toEqual({ value: 1, label: 'Male' })
    expect('git_sha' in meta).toBe(false)
    expect(meta.suppression).toEqual({ threshold: 0, flag_below: 30 })
  })

  test('variables.json carries default_stat and servability', () => {
    expect(byName.get('HAPPY')?.default_stat).toBe('mean')
    expect(byName.get('ATTEND_SVCS')?.default_stat).toBe('proportion')
    expect(byName.get('INCOME')?.servable).toBe(false)
    expect(byName.get('sfi')?.is_derived).toBe(true)
  })

  test('every variable detail file parses and matches its summary', () => {
    for (const summary of variables.variables.slice(0, 8)) {
      const detail = readFixtureJson<Record<string, unknown>>(`v1/${summary.name}/variable.json`)
      expect(detail['name']).toBe(summary.name)
      expect(detail['default_stat']).toBe(summary.default_stat)
    }
  })
})

describe('staticPathFor mirrors the exporter', () => {
  test('every estimate file the exporter wrote is a path the client computes', () => {
    const estimateFiles = index.files.filter((file) => file.kind === undefined)
    expect(estimateFiles.length).toBeGreaterThan(20)
    for (const file of estimateFiles) {
      const variable = byName.get(file.outcome)
      expect(variable, file.outcome).toBeDefined()
      const path = staticPathFor(
        {
          outcome: file.outcome,
          wave: file.wave as 'Y1' | 'MY' | 'Y2',
          stat: file.stat as 'mean' | 'proportion' | 'distribution',
          by: file.by ?? [],
        },
        { variable, breakdowns: meta.breakdowns },
      )
      expect(path, `${file.path} should be computable`).toBe(file.path)
    }
  })

  test('and computed paths point at files that really exist', () => {
    const path = staticPathFor(
      { outcome: 'HAPPY', wave: 'Y1', stat: 'mean', by: ['country_code'] },
      { variable: byName.get('HAPPY'), breakdowns: meta.breakdowns },
    )
    expect(path).toBe('v1/HAPPY/Y1/mean_by-country_code.json')
    const envelope = readFixtureJson<EstimateResponse>(path as string)
    expect(envelope.rows.length).toBeGreaterThan(0)
    expect(envelope.meta.weight).toBe('w_c1')
  })
})

describe('Change and US States are files too (ADR-0035)', () => {
  const listed = (kind: string) => index.files.filter((file) => file.kind === kind)

  test('every change file is the path of its comparison’s request', () => {
    expect(listed('change').length).toBeGreaterThan(3)
    for (const file of listed('change')) {
      const waves = file.waves as Wave[]
      const request = {
        outcome: file.outcome,
        from: waves[0]!,
        to: waves[waves.length - 1]!,
        via: waves.length === 3 ? ('MY' as const) : undefined,
        by: ['country_code'],
      }
      expect(changeStaticPath(request)).toBe(file.path)
    }
  })

  test('every state file, and the US overall beside it, is a path the page computes', () => {
    expect(listed('states').length).toBeGreaterThan(10)
    expect(listed('states_overall')).toHaveLength(listed('states').length)
    for (const file of listed('states')) {
      const request = {
        outcome: file.outcome,
        wave: file.wave as Wave,
        stat: file.stat as Stat,
      }
      expect(statesStaticPath(request)).toBe(file.path)
    }
    for (const file of listed('states_overall')) {
      const request = {
        outcome: file.outcome,
        wave: file.wave as Wave,
        stat: file.stat as Stat,
        by: [],
        scope: 'us_state' as const,
      }
      expect(
        staticPathFor(request, {
          variable: byName.get(file.outcome),
          breakdowns: meta.breakdowns,
        }),
      ).toBe(file.path)
    }
  })

  test('whatever the two pages can be asked is a file: each question and statistic', () => {
    const paths = new Set(index.files.map((file) => file.path))
    for (const name of new Set(index.files.map((file) => file.outcome))) {
      const variable = byName.get(name)!
      const waves = variable.waves_available
      if (!index.files.some((file) => file.outcome === name && file.kind === undefined)) continue
      if (waves.includes('Y1') && waves.includes('Y2')) {
        const path = changeStaticPath(changeRequest(parseChangeSearch({ outcome: name })))
        expect(paths.has(path!), path!).toBe(true)
      }
      const numeric = variable.scale_type === 'scale_0_10' || variable.scale_type === 'count'
      // US States shows 2024 alone (ADR-0040).
      if (waves.includes('Y2')) {
        for (const stat of numeric ? [undefined, 'quantile'] : [undefined]) {
          const search = parseStatesSearch({ outcome: name, stat })
          const path = statesStaticPath(statesRequest(search, variable))
          expect(paths.has(path!), path!).toBe(true)
        }
      }
    }
  })

  test('a request with a filter, or another weight, has no file', () => {
    const change = { outcome: 'HAPPY', from: 'Y1', to: 'Y2', by: ['country_code'] } as const
    expect(changeStaticPath({ ...change, by: ['country_code'], countries: [22] })).toBeNull()
    expect(changeStaticPath({ ...change, by: ['country_code'], rect: true })).toBeNull()
    expect(changeStaticPath({ ...change, by: ['country_code'], scope: 'us_state' })).toBeNull()
    expect(
      changeStaticPath({
        ...change,
        by: ['country_code'],
        filters: [{ column: 'gender', values: [1] }],
      }),
    ).toBeNull()
    expect(changeStaticPath({ ...change, by: ['country_code', 'gender'] })).toBeNull()
    const states = { outcome: 'HAPPY', wave: 'Y1', stat: 'mean' } as const
    expect(statesStaticPath({ ...states, by: ['gender'] })).toBeNull()
    expect(statesStaticPath({ ...states, oriented: true })).toBeNull()
    expect(statesStaticPath({ ...states, filters: [{ column: 'gender', values: [1] }] })).toBeNull()
  })
})

describe('CSV parity (client fallback vs the live server)', () => {
  test('the client CSV for the same query equals /v1/export.csv', () => {
    const envelope = readFixtureJson<EstimateResponse>('v1/HAPPY/Y1/mean_by-country_code.json')
    // With the words for each code, from the same meta the app boots on (G8).
    const clientCsv = responseToCsv(envelope, csvLabels(readFixtureJson<Meta>('meta.json')))
    const serverCsv = readFixtureText('_fixtures/export-sample.csv')

    const metaLines = (csv: string) => csv.split('\n').filter((line) => line.startsWith('#'))
    const headerRow = (csv: string) => csv.split('\n').find((line) => !line.startsWith('#'))
    expect(metaLines(clientCsv)).toEqual(metaLines(serverCsv))
    expect(headerRow(clientCsv)).toBe(headerRow(serverCsv))
    // Same envelope in, same bytes out.
    expect(clientCsv).toBe(serverCsv)
  })
})
