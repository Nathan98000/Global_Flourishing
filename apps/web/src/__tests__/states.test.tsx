// US States (Phase 5): one ranked chart from 2024, every state its own
// (none pooled, ADR-0028) and named by the server, under the US average
// on the same weight (ADR-0041); the states to show are chosen as the
// other pages' countries are.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryHistory } from '@tanstack/react-router'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { resetNegativePathCache } from '../api/staticFirst'
import type { ApiHealth } from '../api/types'
import { RankedBar } from '../charts/RankedBar'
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
  // The whole US on the state weight: what the states are read against.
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

  const overall = {
    row: testRow({ group: {}, estimate: 7.02, ci_lo: 6.95, ci_hi: 7.09, n: 38142 }),
    label: 'US average',
  }
  const chart = (props: Partial<Parameters<typeof RankedBar>[0]> = {}) =>
    render(
      <RankedBar
        rows={sortStateRows(statesResponse.rows, 'desc')}
        meta={testMeta}
        responseMeta={testResponseMeta({ scope: 'us_state', by: ['state'] })}
        variable={sfiVariable}
        color="var(--series-1)"
        labelColumn="state"
        overall={overall}
        {...props}
      />,
    )
  const labels = (container: Element) =>
    [...container.querySelectorAll('g[aria-label="y-axis tick label"] text')]
      .filter((text) => text.textContent)
      .map((text) => text.textContent)

  test('RankedBar names rows by the server and puts the overall row first, whatever the order (ADR-0041)', () => {
    for (const dir of ['desc', 'asc'] as const) {
      const { container, unmount } = chart({ rows: sortStateRows(statesResponse.rows, dir) })
      const states = ['Vermont', 'California', 'Texas', 'New York']
      expect(labels(container)).toEqual([
        'US average',
        ...(dir === 'desc' ? states : [...states].reverse()),
      ])
      // Bold, on a band, in ink — and read by keyboard as the first row.
      const label = [...container.querySelectorAll('text')].find(
        (text) => text.textContent === 'US average',
      )
      expect(label).toHaveAttribute('font-weight', '600')
      expect(container.innerHTML).toContain('var(--control-selected)')
      expect(container.querySelector('circle[fill="var(--ink)"]')).not.toBeNull()
      expect(screen.getAllByRole('listitem')[0]).toHaveAccessibleName('US average, 7.02')
      unmount()
    }
  })

  test('its value is ruled down, dashed, through every row under it — on a share chart too', () => {
    const share = (state: string, estimate: number) =>
      testRow({
        group: { state },
        stat: 'proportion',
        level: 1,
        estimate,
        ci_lo: estimate - 0.05,
        ci_hi: estimate + 0.05,
      })
    const shares = {
      rows: [share('CA', 0.7), share('TX', 0.6), share('VT', 0.5), share('NY', 0.4)],
      responseMeta: testResponseMeta({ stat: 'proportion', scope: 'us_state', by: ['state'] }),
      overall: { row: { ...share('US', 0.55), group: {} }, label: 'US overall' },
    }
    for (const props of [{}, shares]) {
      const { container, unmount } = chart(props)
      // Dashed on the line itself, or on the mark's group.
      const dashed = container.querySelector('[stroke-dasharray="4 3"]') as Element
      const rule = (dashed.matches('line') ? dashed : dashed.querySelector('line')) as Element
      const rows = [...container.querySelectorAll('g[aria-label="y-axis tick label"] text')]
        .filter((text) => text.textContent)
        .map((text) => Number(/,([-\d.]+)\)/.exec(text.getAttribute('transform') ?? '')?.[1]))
      expect(Number(rule.getAttribute('y1'))).toBeLessThan(rows[1] as number)
      expect(Number(rule.getAttribute('y2'))).toBeGreaterThanOrEqual(rows.at(-1) as number)
      unmount()
    }
  })

  test('without an overall row there is neither band nor line', () => {
    const { container } = chart({ overall: undefined })
    expect(labels(container)[0]).toBe('Vermont')
    expect(container.querySelector('[stroke-dasharray]')).toBeNull()
    expect(container.innerHTML).not.toContain('var(--control-selected)')
  })
})

describe('US States view', () => {
  test('the chart’s value label reverses the order and writes dir (ADR-0029)', async () => {
    mockFetch(tier)
    const router = await renderAt('/states')
    await screen.findByRole('group', { name: /Secure Flourishing Index by US state/ })
    expect(screen.getByText('State', { selector: '[data-sort-names]' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Sort: Mean, highest first' }))
    await waitFor(() => expect(router.state.location.searchStr).toBe('?dir=asc'))
  })

  test('the question bar: Question, then States; no Year to choose (ADR-0040, ADR-0041)', async () => {
    mockFetch(tier)
    await renderAt('/states')
    await screen.findByRole('button', { name: /^Question: / })
    expect(barLabels()).toEqual(['Question', 'States'])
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
    const router = await renderAt('/states?level=2')
    fireEvent.click(
      await screen.findByRole('button', { name: 'Question: Secure Flourishing Index — change' }),
    )
    const dialog = screen.getByRole('dialog', { name: 'Question' })
    fireEvent.change(within(dialog).getByRole('searchbox'), { target: { value: 'happi' } })
    fireEvent.click(within(dialog).getByRole('option', { name: /^Happiness/ }))
    await waitFor(() => expect(router.state.location.searchStr).toBe('?outcome=HAPPY'))
  })

  test('there is no map: an old view=map link opens the chart, and nothing is said of it (ADR-0041)', async () => {
    const calls = mockFetch(tier)
    const router = await renderAt('/states?view=map')
    const figure = await screen.findByRole('group', {
      name: /Secure Flourishing Index by US state/,
    })
    expect(router.state.location.searchStr).toBe('')
    expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull()
    expect(screen.queryByRole('group', { name: 'View' })).toBeNull()
    expect(screen.queryByText(/\bmap\b/i)).toBeNull()
    // By value, highest first, under the US average; names, not codes.
    const text = figure.querySelector('svg')?.textContent ?? ''
    expect(text.indexOf('US average')).toBeLessThan(text.indexOf('Vermont'))
    expect(text.indexOf('Vermont')).toBeLessThan(text.indexOf('California'))
    expect(screen.queryByText('VT')).toBeNull()
    // Both from their files; the live service is asked for neither (ADR-0035).
    expect(calls).toContain('/data/v1/sfi/Y2/us_state/mean_by-state.json')
    expect(calls).toContain('/data/v1/sfi/Y2/us_state/mean_overall.json')
    expect(calls.some((url) => /\/v1\/(states|aggregate)\?/.test(url))).toBe(false)
    // The aria summary: the extremes, and what they are read against.
    expect(figure.getAttribute('aria-label')).toMatch(
      /Highest: Vermont 7\.40; lowest: New York 6\.50\. US average: 7\.02\.$/,
    )
    // Its status counts states, not the US's own row (H3).
    expect(screen.getByText(/^Updated: /).textContent).toBe(
      'Updated: Secure Flourishing Index — mean score, 0–10 · 2024 · all states · highest first. 4 states.',
    )
    // No data table (ADR-0022): the only table is the value label's
    // one-row header (ADR-0029).
    expect(screen.queryAllByRole('cell')).toHaveLength(0)
  })

  test('a row’s card is short: the value, its CI and N — no scale, for the US too (ADR-0041)', async () => {
    mockFetch(tier)
    await renderAt('/states')
    const figure = await screen.findByRole('group', {
      name: /Secure Flourishing Index by US state/,
    })
    const cardOf = async (name: string) => {
      const row = within(figure).getByRole('listitem', { name })
      act(() => row.focus())
      const card = await within(figure).findByRole('tooltip')
      await waitFor(() => expect(card.textContent).toContain(name.split(',')[0]))
      return card.textContent ?? ''
    }
    const us = await cardOf('US average, 7.02')
    expect(us).toContain('Mean: 7.02')
    expect(us).toContain('95% CI: [6.95, 7.09]')
    expect(us).toContain('N = 38,142')
    const texas = await cardOf('Texas, 6.80')
    expect(texas).toMatch(/N = \d/)
    for (const card of [us, texas]) expect(card).not.toMatch(/scale|Based on|people/)
  })

  test('why the Atlas says another figure: one short sentence, one press away (ADR-0041)', async () => {
    mockFetch(tier)
    await renderAt('/states')
    const why = await screen.findByRole('button', { name: 'Why the Atlas says 7.21 for the US' })
    expect(why).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(why)
    expect(
      screen.getByText(
        'The Atlas weights answers to match the whole country; this page weights them to match each state.',
      ),
    ).toBeVisible()
  })

  test('States: a tick per state the question has; the chosen ones are charted under the US average, and the URL holds them (ADR-0041)', async () => {
    mockFetch(tier)
    const router = await renderAt('/states')
    const figure = () =>
      screen.findByRole('group', { name: /Secure Flourishing Index by US state/ })
    const rowNames = async () =>
      within(await figure())
        .getAllByRole('listitem')
        .map((item) => item.getAttribute('aria-label')?.split(',')[0])
    expect(await rowNames()).toEqual(['US average', 'Vermont', 'California', 'Texas', 'New York'])
    expect(screen.getByRole('radio', { name: 'All states' })).toBeChecked()
    fireEvent.click(screen.getByRole('radio', { name: 'Choose states' }))
    // The server's names, A–Z — the states with answers, no others.
    expect(
      within(screen.getByRole('list', { name: 'Choose states' }))
        .getAllByRole('checkbox')
        .map((box) => box.closest('label')?.textContent?.trim()),
    ).toEqual(['California', 'New York', 'Texas', 'Vermont'])
    fireEvent.click(screen.getByRole('checkbox', { name: 'Texas' }))
    await waitFor(() => expect(router.state.location.searchStr).toBe('?states=TX'))
    fireEvent.click(screen.getByRole('checkbox', { name: 'California' }))
    await waitFor(() => expect(router.state.location.searchStr).toBe('?states=CA%2CTX'))
    expect(await rowNames()).toEqual(['US average', 'California', 'Texas'])
    expect(screen.getByText('2 states', { selector: 'summary span' })).toBeInTheDocument()
    expect(screen.getByText(/^Updated: /).textContent).toMatch(/ · 2 states · highest first\. 2 /)
    fireEvent.click(screen.getByRole('radio', { name: 'All states' }))
    await waitFor(() => expect(router.state.location.searchStr).toBe(''))
    expect(await rowNames()).toHaveLength(5)
  })

  test('a link to a state without answers says so, with the control still there to change it (ADR-0041)', async () => {
    mockFetch({
      ...tier,
      '/data/v1/sfi/Y2/us_state/mean_by-state.json': {
        ...statesResponse,
        rows: statesResponse.rows.filter((row) => row.group['state'] !== 'TX'),
      },
    })
    await renderAt('/states?states=TX')
    expect(await screen.findByText('Texas has no answers to this question')).toBeInTheDocument()
    expect(screen.queryByRole('figure')).toBeNull()
    expect(screen.getByRole('checkbox', { name: 'Texas' })).toBeChecked()
  })

  test('the CSV holds the chart’s rows, the US first (ADR-0041)', async () => {
    mockFetch(tier)
    const saved: Blob[] = []
    const create = vi.fn((blob: Blob) => {
      saved.push(blob)
      return 'blob:csv'
    })
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    try {
      await renderAt('/states?states=CA,TX')
      await screen.findByRole('group', { name: /Secure Flourishing Index by US state/ })
      fireEvent.click(screen.getByRole('button', { name: 'Download' }))
      fireEvent.click(await screen.findByText(/CSV/))
      await waitFor(() => expect(saved).toHaveLength(1))
      const text = await new Promise<string>((resolve) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.readAsText(saved[0] as Blob)
      })
      const lines = text.split(/\r?\n/).filter((line) => line && !line.startsWith('#'))
      expect(lines).toHaveLength(4)
      expect(lines[1]).toMatch(/US average/)
      expect(lines[2]).toMatch(/California/)
      expect(lines[3]).toMatch(/Texas/)
    } finally {
      click.mockRestore()
    }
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

  test('the header says each thing once: the title, what the question is, and no second 0–10 (ADR-0041)', async () => {
    mockFetch(tier)
    await renderAt('/states')
    await screen.findByRole('group', { name: /Secure Flourishing Index by US state/ })
    const figure = screen.getByRole('figure')
    // A score's own description ends in its range: no line repeats it.
    const description = await screen.findByText(/^Mean of 12 questions/, {
      selector: 'figcaption *',
    })
    expect(description).toBeInTheDocument()
    const words = figure.querySelector('figcaption')?.textContent ?? ''
    expect(words.match(/0–10/g)).toHaveLength(1)
    expect(words).not.toMatch(/2024/)
    // Download beside the title; how the chart is drawn, the note and the
    // key on a row of their own — which states is the question bar's.
    const beside = figure.querySelector('[data-beside]') as HTMLElement
    expect(within(beside).getByRole('button', { name: 'Download' })).toBeInTheDocument()
    const toolbar = figure.querySelector('[data-toolbar]') as HTMLElement
    expect(within(toolbar).getByRole('group', { name: 'Show' })).toBeInTheDocument()
    expect(within(toolbar).getByRole('button', { name: /^Why the Atlas/ })).toBeInTheDocument()
    expect(within(toolbar).getByText('95% CI')).toBeInTheDocument()
    expect(within(figure).queryByText('All states')).toBeNull()
    // No weight jargon, and no line under the chart (ADR-0024).
    expect(screen.queryByText(/state weights/, { selector: 'figcaption *' })).toBeNull()
    expect(screen.getByRole('main').textContent ?? '').not.toContain('weighted so each')
  })

  test('a 0–10 question’s one line says what the ends of its scale mean, and nothing said elsewhere (ADR-0041)', async () => {
    const label = (code: number, text: string) => ({
      code,
      label: text,
      wave: null,
      country_code: null,
      is_nonresponse: false,
    })
    mockFetch({
      ...tier,
      '/data/v1/HAPPY/variable.json': {
        ...happyVariable,
        value_labels: [label(0, 'Extremely unhappy'), label(10, 'Extremely happy')],
        missingness: [],
        scoring: null,
        components: [],
      },
      '/data/v1/HAPPY/Y2/us_state/mean_by-state.json': {
        ...statesResponse,
        meta: { ...statesResponse.meta, outcome: 'HAPPY' },
      },
    })
    await renderAt('/states?outcome=HAPPY')
    expect(
      await screen.findByText('0 = Extremely unhappy, 10 = Extremely happy', {
        selector: 'figcaption *',
      }),
    ).toBeInTheDocument()
    expect(document.querySelector('figcaption')?.textContent).not.toMatch(/0–10|2024|Mean score/)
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
    await renderAt('/states?wave=Y2&adj=true')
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
  })
})
