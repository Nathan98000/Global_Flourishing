// US States (Phase 5): the shipped topology (us-atlas states-10m)
// resolves every state and DC, every state is its own (none pooled,
// ADR-0028), the choropleth wears token fills with the "no estimate"
// swatch for absent states, every state is named by the server, and the
// states are read beside the US overall figure on the same weight.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryHistory } from '@tanstack/react-router'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { resetNegativePathCache } from '../api/staticFirst'
import type { ApiHealth } from '../api/types'
import { holdPointerTips } from '../charts/pointerHold'
import { RankedBar } from '../charts/RankedBar'
import { StateChoropleth, stateTipText } from '../charts/StateChoropleth'
import { POSTAL_TO_FIPS, featuresFromUsTopology, joinStates } from '../charts/usTopology'
import { createAppRouter } from '../router'
import {
  happyVariable,
  sfiVariable,
  testMeta,
  testResponse,
  testResponseMeta,
  testRow,
} from '../test-utils/fixtures'
import { barLabels } from '../test-utils/bar'
import { sortStateRows } from '../views/stateRows'

const topology = JSON.parse(
  readFileSync(join(process.cwd(), 'node_modules', 'us-atlas', 'states-10m.json'), 'utf8'),
) as unknown
const features = featuresFromUsTopology(topology)

const okHealth: ApiHealth = {
  status: 'ok',
  service: 'flourish-atlas-api',
  version: '0.2.0',
  git_sha: 'abc1234def',
  data: 'ok',
  data_version: 'test.1.0.0',
}

const stateRow = (state: string, estimate: number, extra = {}) =>
  testRow({
    group: { state },
    estimate,
    ci_lo: estimate - 0.1,
    ci_hi: estimate + 0.1,
    weight: 'w_state_c2',
    ...extra,
  })

const statesResponse = testResponse(
  [stateRow('CA', 7.1), stateRow('TX', 6.8), stateRow('VT', 7.4), stateRow('NY', 6.5)],
  {
    outcome: 'sfi',
    waves: ['Y2'],
    scope: 'us_state',
    weight_key: 'us_state:y2',
    weight: 'w_state_c2',
    by: ['state'],
  },
)

type Routes = Record<string, unknown | Response>

function mockFetch(routes: Routes) {
  const calls: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      calls.push(url)
      for (const [needle, value] of Object.entries(routes)) {
        if (!url.includes(needle)) continue
        if (value instanceof Response) return value.clone()
        return new Response(JSON.stringify(value), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      return new Response('not found', { status: 404 })
    }),
  )
  return calls
}

const tier: Routes = {
  '/data/meta.json': testMeta,
  '/data/variables.json': { variables: [sfiVariable, happyVariable] },
  '/data/v1/sfi/variable.json': {
    ...sfiVariable,
    value_labels: [],
    missingness: [],
    scoring: null,
    components: [],
  },
  '/data/v1/sfi/Y2/mean_by-country_code.json': testResponse(
    [
      testRow({ group: { country_code: 1 }, estimate: 6.9 }),
      testRow({ group: { country_code: 22 }, estimate: 7.21, ci_lo: 7.1, ci_hi: 7.32, n: 38299 }),
    ],
    { outcome: 'sfi', waves: ['Y2'] },
  ),
  '/health': okHealth,
  '/data/v1/sfi/Y2/us_state/mean_by-state.json': statesResponse,
  // The whole US on the state weight: the reference the states are read against.
  '/us_state/mean_overall.json': testResponse(
    [
      testRow({
        group: {},
        estimate: 7.02,
        ci_lo: 6.95,
        ci_hi: 7.09,
        n: 38142,
        weight: 'w_state_c2',
      }),
    ],
    { outcome: 'sfi', scope: 'us_state', weight_key: 'us_state:y2', weight: 'w_state_c2', by: [] },
  ),
  'states-10m': topology,
}

afterEach(() => {
  vi.unstubAllGlobals()
  resetNegativePathCache()
})

async function renderAt(path: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }))
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  await router.load()
  return router
}

describe('the states topology', () => {
  test('resolves the fifty states and DC, and nothing else', () => {
    expect(features).toHaveLength(51)
    const ids = new Set(features.map((item) => String(item.id)))
    for (const [postal, fips] of Object.entries(POSTAL_TO_FIPS)) {
      expect(ids.has(fips), postal).toBe(true)
    }
    // Territories in the file are dropped: no respondents there.
    expect(ids.has('72')).toBe(false)
  })

  test('each state fills its own feature; an unknown code is reported, not dropped silently', () => {
    // A pooled group's code is no state's: reported, never spread over
    // its members (ADR-0028).
    const { entries, unmatched } = joinStates(
      [...statesResponse.rows, stateRow('ZZ', 1), stateRow('ME_NH_RI_VT', 7)],
      features,
    )
    expect(unmatched).toEqual(['ZZ', 'ME_NH_RI_VT'])
    expect(entries).toHaveLength(51)
    const byName = new Map(entries.map((entry) => [entry.name, entry]))
    expect(byName.get('Vermont')?.code).toBe('VT')
    expect(byName.get('Vermont')?.value).toBe(7.4)
    expect(byName.get('California')?.code).toBe('CA')
    // A state with no estimate keeps its feature, with no row — Maine
    // included, whatever its neighbour shows.
    expect(byName.get('Ohio')?.row).toBeNull()
    expect(byName.get('Maine')?.row).toBeNull()
    expect(entries.filter((entry) => entry.row !== null)).toHaveLength(4)
  })

  test('the choropleth paints token fills, the empty fill for absent states and names from meta', () => {
    const { container } = render(
      <StateChoropleth
        rows={statesResponse.rows}
        responseMeta={testResponseMeta({ scope: 'us_state', by: ['state'] })}
        features={features}
        meta={testMeta}
      />,
    )
    const svg = container.querySelector('svg')
    expect(svg).not.toBeNull()
    const html = svg?.innerHTML ?? ''
    expect(html).toContain('var(--seq-')
    expect(html).toContain('var(--map-empty)')
    expect(html).not.toMatch(/#[0-9a-f]{6}/i)
    // Seven shades: the highest state wears the ramp's seventh step, and
    // nothing the two deeper ones (Compare two's grid's alone).
    expect(html).toContain('var(--seq-700)')
    expect(html).not.toMatch(/--seq-[89]00/)
    expect(svg?.querySelectorAll('path').length).toBeGreaterThanOrEqual(51)
    // No state wears a pooled group's dashed outline.
    expect(svg?.querySelector('g[stroke-dasharray]')).toBeNull()
    // Cards name the state as the server does, then the value in words,
    // its CI and its n (Plot renders tips on hover, so the text is
    // checked through the function the mark uses).
    const { entries } = joinStates(statesResponse.rows, features)
    const tip = (name: string) =>
      stateTipText(
        entries.find((entry) => entry.name === name) as (typeof entries)[number],
        testMeta,
        { range: { min: 0, max: 10 } },
      )
    expect(tip('California').split('\n')).toEqual([
      'California',
      'Mean: 7.10 on a 0–10 scale',
      '95% CI: [7.00, 7.20]',
      expect.stringMatching(/^Based on \d[\d,]* people$/),
    ])
    expect(tip('Vermont').split('\n').slice(0, 2)).toEqual([
      'Vermont',
      'Mean: 7.40 on a 0–10 scale',
    ])
    expect(tip('Ohio')).toBe('Ohio\nNo estimate')
  })
})

describe('state rows', () => {
  test('by value in either direction, valueless last, ties by the server’s names', () => {
    const rows = [
      stateRow('TX', 6.8),
      stateRow('CA', 7.1),
      stateRow('NY', null as unknown as number, { estimate: null }),
    ]
    expect(sortStateRows(rows, 'desc').map((row) => row.group['state'])).toEqual(['CA', 'TX', 'NY'])
    expect(sortStateRows(rows, 'asc').map((row) => row.group['state'])).toEqual(['TX', 'CA', 'NY'])
    // A tie reads in the server's names: California before Vermont.
    const tied = [stateRow('VT', 7.1), stateRow('CA', 7.1)]
    const label = (code: string) => testMeta.state_labels[code]?.name ?? code
    expect(sortStateRows(tied, 'desc', label).map((row) => row.group['state'])).toEqual([
      'CA',
      'VT',
    ])
  })

  test('RankedBar labels rows by the server’s state names and draws the reference', () => {
    const { container } = render(
      <RankedBar
        rows={sortStateRows(statesResponse.rows, 'desc')}
        meta={testMeta}
        responseMeta={testResponseMeta({ scope: 'us_state', by: ['state'] })}
        variable={sfiVariable}
        color="var(--series-1)"
        labelColumn="state"
        reference={{ value: 7.21, label: 'US overall (state weights)' }}
      />,
    )
    const text = container.querySelector('svg')?.textContent ?? ''
    expect(text).toContain('Vermont')
    expect(text).toContain('California')
    expect(text).not.toContain('VT')
    expect(text).toContain('US overall (state weights)')
  })
})

describe('the US overall label', () => {
  /** An element's drawn y: its own translate, plus its group's. */
  const drawnY = (element: Element) =>
    [element, element.parentElement].reduce((y, node) => {
      const match = /translate\([^,]+,([-\d.]+)\)/.exec(node?.getAttribute('transform') ?? '')
      return y + (match ? Number(match[1]) : 0)
    }, 0)

  test('on a share chart it sits above the first bar, never on the axis below', () => {
    const rows = ['CA', 'TX', 'VT', 'NY'].map((state, index) =>
      testRow({
        group: { state },
        stat: 'proportion',
        level: 1,
        estimate: 0.4 + index / 10,
        ci_lo: 0.35 + index / 10,
        ci_hi: 0.45 + index / 10,
      }),
    )
    const { container } = render(
      <RankedBar
        rows={rows}
        meta={testMeta}
        responseMeta={testResponseMeta({ stat: 'proportion', scope: 'us_state', by: ['state'] })}
        variable={sfiVariable}
        color="var(--series-1)"
        labelColumn="state"
        reference={{ value: 55, label: 'US overall (state weights)' }}
      />,
    )
    const svg = container.querySelector('svg') as SVGSVGElement
    const label = [...svg.querySelectorAll('text')].find(
      (text) => text.textContent === 'US overall (state weights)',
    ) as SVGTextElement
    // Its baseline (the text runs up from it) above the first bar's top.
    const firstBar = svg.querySelector('g[aria-label="bar"] > path') as SVGPathElement
    const barTop = Number(/^M[-\d.]+,([-\d.]+)/.exec(firstBar.getAttribute('d') ?? '')?.[1])
    expect(drawnY(label)).toBeLessThan(barTop)
    // The axis's labels are on top, as on the dot plots (G16), and the
    // label clears them, above.
    const tick = svg.querySelector('g[aria-label="x-axis tick label"] text') as SVGTextElement
    expect(drawnY(tick)).toBeLessThan(barTop)
    expect(drawnY(label)).toBeLessThan(drawnY(tick))
  })
})

describe('US States view', () => {
  test('the chart’s value label reverses the order and writes dir; the map has none (ADR-0029)', async () => {
    mockFetch(tier)
    const router = await renderAt('/states?view=bars')
    await screen.findByRole('group', { name: /Secure Flourishing Index by US state/ })
    expect(screen.getByText('State', { selector: '[data-sort-names]' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Sort: Mean, highest first' }))
    await waitFor(() => expect(router.state.location.searchStr).toBe('?dir=asc'))
    cleanup()
    await renderAt('/states?view=map')
    await screen.findByRole('img', { name: /Secure Flourishing Index by US state/ })
    expect(screen.queryByRole('button', { name: /^Sort: / })).toBeNull()
  })

  test('the question bar: Question, then Find a state; no Year to choose (ADR-0040)', async () => {
    mockFetch(tier)
    await renderAt('/states')
    await screen.findByRole('button', { name: /^Question: / })
    expect(barLabels()).toEqual(['Question', 'Find a state'])
    expect(screen.queryByRole('group', { name: 'Year' })).toBeNull()
    // The deck: what you can see, then how to read it (F18) — no "state
    // weights".
    expect(
      screen.getByText(
        'How each US state compared with the country as a whole in 2024. Smaller states rest on fewer people, so their intervals are wider.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText(/state weights/)).toBeNull()
  })

  test('the one question picker: every question; a pick writes the outcome and clears the answer', async () => {
    mockFetch(tier)
    const router = await renderAt('/states?view=bars&level=2')
    fireEvent.click(
      await screen.findByRole('button', { name: 'Question: Secure Flourishing Index — change' }),
    )
    const dialog = screen.getByRole('dialog', { name: 'Question' })
    fireEvent.change(within(dialog).getByRole('searchbox'), { target: { value: 'happi' } })
    fireEvent.click(within(dialog).getByRole('option', { name: /^Happiness/ }))
    await waitFor(() => expect(router.state.location.searchStr).toBe('?outcome=HAPPY'))
  })

  test('the map view (an old view=map link): states beside one US figure; why the Atlas’s differs, one press away', async () => {
    const calls = mockFetch(tier)
    await renderAt('/states?view=map')
    const figure = await screen.findByRole('img', { name: /Secure Flourishing Index by US state/ })
    expect(figure).toBeInTheDocument()
    // One US figure (F14): the whole US on the state weight, by name.
    const strip = document.querySelector('[data-benchmark]') as HTMLElement
    expect(within(strip).getByText('United States overall')).toBeInTheDocument()
    expect(await within(strip).findByText('7.02')).toBeInTheDocument()
    expect(within(strip).getByText('95% CI: [6.95, 7.09]')).toBeInTheDocument()
    // The n, and no weight code: the weighting is said in words.
    expect(screen.getByText('based on 38,142 people')).toBeInTheDocument()
    expect(screen.queryByText(/US overall \(state weights\)/)).toBeNull()
    // The Atlas's figure, on the national weight, waits behind a button
    // that says what it explains, its CI and n intact (ADR-0040).
    const why = await within(strip).findByRole('button', { name: 'Why the Atlas says 7.21' })
    expect(why).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(why)
    expect(
      within(strip).getByText(
        /for the country as a whole: 7\.21 \(95% CI: \[7\.10, 7\.32\]\)\. Based on 38,299 people\.$/,
      ),
    ).toBeVisible()
    // The legend row says what the colours can't, beside the ramp.
    expect(
      await screen.findByText(
        /Smaller states rest on fewer people — the chart shows each state’s 95% CI/,
      ),
    ).toBeInTheDocument()
    // Both from their files; the live service is asked for neither (ADR-0035).
    expect(calls).toContain('/data/v1/sfi/Y2/us_state/mean_by-state.json')
    expect(calls).toContain('/data/v1/sfi/Y2/us_state/mean_overall.json')
    expect(calls.some((url) => /\/v1\/(states|aggregate)\?/.test(url))).toBe(false)
    // The topology arrives inside the lazy chunk, never before; nothing
    // is pooled, so the legend has no pooled entry (ADR-0028).
    expect(await screen.findByText('no estimate')).toBeInTheDocument()
    expect(screen.queryByText(/pooled/i)).toBeNull()
    // The aria summary names states, not codes.
    expect(figure.getAttribute('aria-label')).toContain('Highest: Vermont 7.40')
    // The map has no keyboard reading: its summary says where the numbers
    // are (H2); its status counts states (H3).
    expect(figure.getAttribute('aria-label')).toMatch(/in the CSV \(Download\)\.$/)
    expect(screen.getByText(/^Updated: /).textContent).toMatch(
      /^Updated: Secure Flourishing Index — mean score, 0–10 · 2024\. \d+ states?\.$/,
    )
    // No data table (ADR-0022): each state's card carries its numbers.
    expect(screen.queryByText('Data table')).toBeNull()
    // No data table: no cell anywhere — the only table is the value
    // label's one-row header (ADR-0029).
    expect(screen.queryAllByRole('cell')).toHaveLength(0)
    expect(screen.queryByText('VT')).toBeNull()
  })

  test('with the live service off the page answers from its files, Median too (ADR-0035)', async () => {
    const calls = mockFetch({
      ...tier,
      '/health': new TypeError('fetch failed'),
      '/data/v1/sfi/Y2/us_state/quantile_by-state.json': {
        ...statesResponse,
        meta: { ...statesResponse.meta, stat: 'quantile' },
        rows: statesResponse.rows.map((row) => ({ ...row, stat: 'quantile', p: 0.5 })),
      },
      '/data/v1/sfi/Y2/us_state/quantile_overall.json': testResponse(
        [testRow({ group: {}, stat: 'quantile', p: 0.5, estimate: 7.4 })],
        { outcome: 'sfi', stat: 'quantile', scope: 'us_state', by: [] },
      ),
    })
    const router = await renderAt('/states')
    await screen.findByRole('group', { name: /Secure Flourishing Index by US state/ })
    // Long enough for the check to have failed twice, and Correlates marked.
    await screen.findByRole('link', { name: /^Correlates — needs the live data service/ })
    const median = screen.getByRole('radio', { name: 'Median' })
    expect(median).not.toBeDisabled()
    fireEvent.click(median)
    await waitFor(() => expect(router.state.location.searchStr).toContain('stat=quantile'))
    expect(
      await screen.findByRole('button', { name: 'Sort: Median, highest first' }),
    ).toBeInTheDocument()
    await waitFor(() => expect(calls).toContain('/data/v1/sfi/Y2/us_state/quantile_by-state.json'))
    expect(screen.queryByText(/(This view|Median) (— )?needs the live data service/)).toBeNull()
  })

  test('the header is a heading: the title, the question, one line on what is drawn (ADR-0040)', async () => {
    mockFetch(tier)
    await renderAt('/states?view=bars')
    await screen.findByRole('group', { name: /Secure Flourishing Index by US state/ })
    const figure = screen.getByRole('figure')
    // The statistic and the year; the value's label says the order, and
    // the announcement the whole state.
    expect(
      screen.getByText('Mean score, 0–10 · 2024', { selector: 'figcaption *' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/^Updated: /).textContent).toMatch(/ · 2024 · highest first\. /)
    expect(
      await screen.findByText(/^Mean of 12 questions/, { selector: 'figcaption *' }),
    ).toBeInTheDocument()
    // Download beside the title; how the chart is drawn, and its key, on a
    // row of their own — finding a state is the question bar's.
    const beside = figure.querySelector('[data-beside]') as HTMLElement
    expect(within(beside).getByRole('button', { name: 'Download' })).toBeInTheDocument()
    const toolbar = figure.querySelector('[data-toolbar]') as HTMLElement
    expect(within(toolbar).getByRole('group', { name: 'Show' })).toBeInTheDocument()
    expect(within(toolbar).getByRole('group', { name: 'View' })).toBeInTheDocument()
    expect(within(toolbar).getByText('95% CI')).toBeInTheDocument()
    expect(within(figure).queryByLabelText('Find a state')).toBeNull()
    // No weight jargon, and no line under the chart (ADR-0024).
    expect(screen.queryByText(/state weights/, { selector: 'figcaption *' })).toBeNull()
    expect(screen.getByRole('main').textContent ?? '').not.toContain('weighted so each')
  })

  test('where the Atlas shows the same figure there is nothing to explain (ADR-0040)', async () => {
    mockFetch({
      ...tier,
      '/data/v1/sfi/Y2/mean_by-country_code.json': testResponse(
        [testRow({ group: { country_code: 22 }, estimate: 7.019 })],
        { outcome: 'sfi', waves: ['Y2'] },
      ),
    })
    await renderAt('/states')
    await screen.findByRole('group', { name: /Secure Flourishing Index by US state/ })
    expect(await screen.findByText('7.02')).toBeInTheDocument()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(screen.queryByRole('button', { name: /Why the Atlas/ })).toBeNull()
  })

  test('no adjustment box: an old adj=true link shows the page without it, never asked for (ADR-0034)', async () => {
    const calls = mockFetch(tier)
    await renderAt('/states?wave=Y2&view=bars&adj=true')
    await screen.findByRole('group', { name: /Secure Flourishing Index by US state/ })
    expect(screen.queryByRole('checkbox')).toBeNull()
    const text = screen.getByRole('main').textContent ?? ''
    expect(text).not.toMatch(/adjust/i)
    expect(text).not.toContain('This link asked for something')
    expect(calls).toContain('/data/v1/sfi/Y2/us_state/mean_by-state.json')
    expect(calls.some((url) => url.includes('adj'))).toBe(false)
  })

  const earlyVariable = {
    ...happyVariable,
    name: 'EARLY',
    display_name: 'Asked early',
    waves_available: ['Y1'],
  }

  test('it lists only the questions asked in 2024; a link to another says so, with the way to it (ADR-0040)', async () => {
    const calls = mockFetch({
      ...tier,
      '/data/variables.json': { variables: [sfiVariable, happyVariable, earlyVariable] },
    })
    await renderAt('/states')
    fireEvent.click(await screen.findByRole('button', { name: /^Question: / }))
    expect(screen.getByRole('searchbox')).toHaveAttribute('placeholder', 'Search 2 questions')
    cleanup()
    // The old link that named the year too is told once.
    await renderAt('/states?outcome=EARLY&wave=Y1')
    expect(await screen.findByText('No 2024 answers for “Asked early”')).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'See its answers from 2023, by country, on Segments' }),
    ).toHaveAttribute('href', '/segments?outcome=EARLY')
    expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull()
    expect(screen.queryByRole('figure')).toBeNull()
    expect(barLabels()).toEqual(['Question'])
    // Nothing was asked for that could only be refused.
    expect(calls.some((url) => /EARLY\/Y\d\/|\/v1\/(states|aggregate)\?/.test(url))).toBe(false)
  })

  test('an old link to another year opens 2024 and says so; one to 2024 opens it in silence (ADR-0040)', async () => {
    const calls = mockFetch(tier)
    const router = await renderAt('/states?wave=Y1')
    expect(
      await screen.findByText(
        /^This page shows 2024 answers only; the link asked for another year\./,
      ),
    ).toHaveAttribute('data-params', 'wave')
    await screen.findByRole('group', { name: /Secure Flourishing Index by US state/ })
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    await waitFor(() => expect(router.state.location.searchStr).toBe(''))
    cleanup()
    const silent = await renderAt('/states?wave=Y2')
    await screen.findByRole('group', { name: /Secure Flourishing Index by US state/ })
    expect(silent.state.location.searchStr).toBe('')
    expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull()
    expect(calls.some((url) => url.includes('/Y1/'))).toBe(false)
  })

  test('a question no one in the United States was asked says so in place of an empty chart', async () => {
    mockFetch({
      ...tier,
      '/data/v1/sfi/Y2/us_state/mean_by-state.json': { ...statesResponse, rows: [] },
    })
    await renderAt('/states')
    expect(
      await screen.findByText('The United States has no answers to this question'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('figure')).toBeNull()
    expect(screen.getByLabelText('Find a state')).toBeDisabled()
  })

  test('with no view the page opens on the chart: each state by value, the US line labelled (ADR-0030)', async () => {
    mockFetch(tier)
    const router = await renderAt('/states')
    const figure = await screen.findByRole('group', {
      name: /Secure Flourishing Index by US state/,
    })
    expect(router.state.location.searchStr).toBe('')
    expect(
      within(screen.getByRole('group', { name: 'View' })).getByLabelText('Chart'),
    ).toBeChecked()
    const text = figure.querySelector('svg')?.textContent ?? ''
    expect(text).toContain('United States overall')
    // By value, highest first: Vermont (7.40) before California.
    expect(text.indexOf('Vermont')).toBeLessThan(text.indexOf('California'))
  })

  test('on a phone, Find a state moves the page once the sheet has closed — at once with reduced motion (H4)', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('40rem') || query.includes('reduce'),
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }))
    const scrolled = vi.fn()
    Element.prototype.scrollIntoView = scrolled
    const focus = vi.spyOn(HTMLElement.prototype, 'focus')
    try {
      mockFetch(tier)
      await renderAt('/states')
      await screen.findByRole('group', { name: /Secure Flourishing Index by US state/ })
      const options = screen.getByRole('button', { name: 'Options' })
      fireEvent.click(options)
      const sheet = screen.getByRole('dialog', { name: 'Chart options' })
      fireEvent.change(within(sheet).getByLabelText('Find a state'), { target: { value: 'TX' } })
      // Nothing moves under the open sheet…
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(scrolled).not.toHaveBeenCalled()
      // …Done closes it, focus goes back to Options without scrolling
      // there, and only then does the page move, at once.
      fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }))
      expect(options).toHaveFocus()
      expect(focus).toHaveBeenLastCalledWith({ preventScroll: true })
      await waitFor(() =>
        expect(scrolled).toHaveBeenCalledWith({ block: 'center', behavior: 'auto' }),
      )
    } finally {
      focus.mockRestore()
    }
  })

  test('after a find, a resting mouse opens no second card until it moves (H4)', () => {
    const move = (x: number, y: number, target: EventTarget = window) => {
      const event = new MouseEvent('pointermove', { clientX: x, clientY: y, bubbles: true })
      Object.defineProperty(event, 'pointerType', { value: 'mouse' })
      target.dispatchEvent(event)
    }
    const chart = document.createElement('div')
    document.body.append(chart)
    const seen = vi.fn()
    chart.addEventListener('pointermove', seen)
    move(40, 60, chart)
    expect(seen).toHaveBeenCalledTimes(1)
    holdPointerTips()
    // The page scrolled: the browser reports the same point again.
    move(40, 60, chart)
    expect(seen).toHaveBeenCalledTimes(1)
    // A real move lets the pointer through again.
    move(41, 60, chart)
    move(42, 60, chart)
    expect(seen).toHaveBeenCalledTimes(3)
    chart.remove()
  })

  test('Find a state picks it out on the chart and the map and holds its card open, until cleared', async () => {
    mockFetch(tier)
    const router = await renderAt('/states')
    const figure = await screen.findByRole('group', {
      name: /Secure Flourishing Index by US state/,
    })
    const find = screen.getByLabelText('Find a state') as HTMLSelectElement
    // The server's state names, a list to pick from.
    expect([...find.options].map((option) => option.textContent)).toEqual([
      'Choose a state',
      'California',
      'New York',
      'Texas',
      'Vermont',
    ])
    // Finding it brings its card to the middle of the screen (G5).
    const scrolled = vi.fn()
    Element.prototype.scrollIntoView = scrolled
    fireEvent.change(find, { target: { value: 'TX' } })
    // The chart: its row picked out, its card open with no pointer.
    // (The pointer's own tip is an empty group until hovered.)
    const tips = (root: Element) =>
      [...root.querySelectorAll('g[aria-label="tip"]')].map((tip) => tip.textContent).join('|')
    await waitFor(() => expect(tips(figure)).toContain('Texas'))
    await waitFor(() =>
      expect(scrolled).toHaveBeenCalledWith(expect.objectContaining({ block: 'center' })),
    )
    expect(figure.innerHTML).toContain('var(--control-selected)')
    // View state, not data: the URL is unchanged.
    expect(router.state.location.searchStr).toBe('')
    // The map: the same state outlined in ink, its card open too.
    fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByLabelText('Map'))
    await screen.findByText('no estimate')
    const map = screen.getByRole('img', { name: /Secure Flourishing Index by US state/ })
    await waitFor(() => expect(tips(map)).toContain('Texas'))
    expect(map.innerHTML).toContain('stroke="var(--ink)"')
    // Cleared: no card held, no outline.
    fireEvent.change(screen.getByLabelText('Find a state'), { target: { value: '' } })
    await waitFor(() => expect(tips(map)).not.toContain('Texas'))
    expect(map.innerHTML).not.toContain('stroke="var(--ink)"')
  })
})
