// The Correlates view (Phase 6): what goes with a measure, from two
// /v1/correlates envelopes — the ranked list for one country and the same
// measures across countries, one view at a time. The guards that matter:
// a correlation is a point estimate and gets no interval anywhere (no
// whisker, no "95%"); the adjusted model is gone from the page
// (ADR-0018) and an old link's `adjusted` is reported, never sent; the
// caveat is said in the deck as plain sentences, and no line sits under
// a chart (ADR-0024).

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryHistory } from '@tanstack/react-router'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { predictorOrder } from '../api/correlates'
import { resetNegativePathCache } from '../api/staticFirst'
import type {
  ApiHealth,
  CorrelationsResponse,
  EstimateRow,
  PairResponse,
  VariableDetail,
  VariableSummary,
} from '../api/types'
import { shareLabel, shareTint } from '../charts/CrossTab'
import {
  DIVERGING_RAMP,
  SEQUENTIAL_RAMP,
  SHARE_RAMP,
  divergingTint,
  signMark,
  tipText,
} from '../charts/theme'
import { RankedBar, wrapLabel } from '../charts/RankedBar'
import { HEAT_CELL_PAD, HeatTable, columnsPastEdge } from '../charts/HeatTable'
import { pairToCsv } from '../export/csv'
import { formatEstimate } from '../format'
import { createAppRouter } from '../router'
import { MIDYEAR_NOTE } from '../waves'
import { headingColumnWidth } from '../views/correlates/CompareSeveral'
import {
  attendVariable,
  happyVariable,
  sfiVariable,
  testMeta,
  testResponse,
  testResponseMeta,
  testRow,
} from '../test-utils/fixtures'
import { barLabels } from '../test-utils/bar'
import {
  CORRELATION_SCALE,
  askedInTooFew,
  axisEnds,
  belowFloor,
  averagedOver,
  coverageLine,
  pooledPlace,
  countriesByName,
  fewPeople,
  heatCells,
  acrossSubtitle,
  legendEnds,
  pairAxisTitle,
  shareCI,
  pairBarTip,
  pairCellTip,
  pinnedFirst,
  rankedSubtitle,
  rankedTip,
  starred,
  shortName,
  statisticPhrase,
  tooFewCountries,
  waveNote,
} from '../views/correlatesRows'

const okHealth: ApiHealth = {
  status: 'ok',
  service: 'flourish-atlas-api',
  version: '0.2.0',
  git_sha: 'abc1234def',
  data: 'ok',
  data_version: 'test.1.0.0',
}

const lonelyVariable: VariableSummary = {
  ...happyVariable,
  name: 'LONELY',
  display_name: 'Loneliness',
  direction: 'lower_better',
  polarity: 'ascending',
  waves_available: ['Y1'],
}

const urbanVariable: VariableSummary = {
  ...happyVariable,
  name: 'URBAN_RURAL',
  display_name: 'Urban or rural',
  scale_type: 'nominal',
  direction: 'none',
  polarity: 'ascending',
  min: 1,
  max: 4,
  default_stat: 'proportion',
}

const todayVariable: VariableSummary = {
  ...happyVariable,
  name: 'WB_TODAY',
  display_name: 'Life evaluation today',
  wording: 'On which step of the ladder do you stand today?',
}

const incomeVariable: VariableSummary = {
  ...attendVariable,
  name: 'INCOME_FEELINGS',
  display_name: 'Feelings about household income',
  family: 'demographics',
  subfamily: null,
  min: 1,
  max: 4,
}

const sfiDetail: VariableDetail = {
  ...sfiVariable,
  value_labels: [],
  missingness: [],
  scoring: null,
  components: [{ name: 'HAPPY', display_name: 'Happiness', wording: null, value_labels: [] }],
}

const happyDetail: VariableDetail = {
  ...happyVariable,
  value_labels: [],
  missingness: [],
  scoring: null,
  components: [],
}

/** An unadjusted row: a point estimate, no interval of any kind. */
const plainRow = (predictor: string, estimate: number, code?: number, n = 54) =>
  testRow({
    group: code === undefined ? {} : { country_code: code },
    predictor,
    stat: 'pearson_r',
    estimate,
    se: null,
    ci_lo: null,
    ci_hi: null,
    ci_method: 'none',
    se_method: 'none',
    n,
  })

const rankedPlain = testResponse([plainRow('LONELY', -0.52), plainRow('ATTEND_SVCS', 0.31)], {
  outcome: 'HAPPY',
  stat: 'pearson_r',
  se_method: 'none',
  by: [],
  filters: { country_code: [22] },
  adjusted: false,
  controls: [],
  model: null,
  min_n: 20,
  n_excluded: 1,
})

/** Across countries; the last cell rests on too few cases to rank. */
const acrossPlain = testResponse(
  [
    plainRow('LONELY', -0.52, 1),
    plainRow('LONELY', -0.4, 22),
    plainRow('ATTEND_SVCS', 0.31, 1),
    plainRow('ATTEND_SVCS', 0.05, 22, 7),
  ],
  {
    outcome: 'HAPPY',
    stat: 'pearson_r',
    se_method: 'none',
    by: ['country_code'],
    adjusted: false,
    min_n: 20,
    n_excluded: 0,
  },
)

/** Service attendance (columns: Never → Weekly, its aligned order) by
 * Feelings about household income (rows: very difficult → living
 * comfortably) in the United States, as the cross-tab the pair endpoint
 * serves; cells with fewer than 5 people are flagged. */
const FEELINGS = [
  { code: 4, label: 'Finding it very difficult on present income' },
  { code: 3, label: 'Finding it difficult on present income' },
  { code: 2, label: 'Getting by on present income' },
  { code: 1, label: 'Living comfortably on present income' },
]
const ATTEND = [
  { code: 3, label: 'Never', share: 0.3, n: 18 },
  { code: 2, label: 'Sometimes', share: 0.3, n: 18 },
  { code: 1, label: 'Weekly', share: 0.4, n: 24 },
]
/** Each column's shares and counts, rows in FEELINGS order. */
const GRID: [number, number][][] = [
  [
    [0.5, 9],
    [0.3, 5],
    [0.15, 3],
    [0.05, 1],
  ],
  [
    [0.3, 5],
    [0.3, 5],
    [0.3, 6],
    [0.1, 2],
  ],
  [
    [0.1, 2],
    [0.2, 5],
    [0.3, 7],
    [0.4, 10],
  ],
]

const pairFixture: PairResponse = {
  x: 'ATTEND_SVCS',
  y: 'INCOME_FEELINGS',
  x_grouping: 'answers',
  y_grouping: 'answers',
  correlation: plainRow('ATTEND_SVCS', 0.31, undefined, 60),
  min_n: 20,
  columns: ATTEND.map((column) => ({
    ...column,
    ci_lo: column.share - 0.1,
    ci_hi: column.share + 0.1,
    flagged: false,
  })),
  rows: FEELINGS,
  cells: ATTEND.flatMap((column, i) =>
    FEELINGS.map((row, j) => {
      const [share, n] = GRID[i]?.[j] ?? [0, 0]
      return { x: column.code, y: row.code, share, n, flagged: n < 5 }
    }),
  ),
  shares: testResponse(
    ATTEND.flatMap((column, i) =>
      FEELINGS.map((row, j) => {
        const [share, n] = GRID[i]?.[j] ?? [0, 0]
        return testRow({
          group: { ATTEND_SVCS: column.code, INCOME_FEELINGS: row.code },
          stat: 'proportion',
          estimate: share,
          se: 0.02,
          ci_lo: Math.max(0, share - 0.04),
          ci_hi: share + 0.04,
          n,
          sum_w: column.n,
        })
      }),
    ),
    {
      outcome: 'INCOME_FEELINGS',
      scale_type: 'ordinal',
      stat: 'proportion',
      by: ['ATTEND_SVCS', 'INCOME_FEELINGS'],
      filters: { country_code: [22] },
      n_valid: 60,
    },
  ),
  cell_flag_below: 5,
  column_flag_below: 10,
}

/** The pair's correlation in each country (Compare two, in every country). */
const pairAcross = testResponse(
  [plainRow('INCOME_FEELINGS', 0.12, 1, 8), plainRow('INCOME_FEELINGS', 0.31, 22, 60)],
  {
    outcome: 'ATTEND_SVCS',
    stat: 'pearson_r',
    se_method: 'none',
    by: ['country_code'],
    adjusted: false,
    min_n: 20,
    n_excluded: 0,
  },
)

/** A three-question table: one pair estimated, one built from the same
 * answers (never estimated), one resting on too few people. */
const tableFixture: CorrelationsResponse = {
  meta: {
    data_version: 'test.1.0.0',
    vars: ['HAPPY', 'LONELY', 'ATTEND_SVCS'],
    wave: 'Y1',
    stat: 'pearson_r',
    weight_key: 'y1',
    weight: 'w_c1',
    ci_level: 0.95,
    suppression: { threshold: 0, flag_below: 0 },
    n_frame: 60,
    filters: { country_code: [22] },
    min_n: 20,
  },
  pairs: [
    {
      a: 'HAPPY',
      b: 'LONELY',
      shares_answers: false,
      below_min_n: false,
      correlation: plainRow('LONELY', -0.52),
    },
    { a: 'HAPPY', b: 'ATTEND_SVCS', shares_answers: true, below_min_n: false, correlation: null },
    {
      a: 'LONELY',
      b: 'ATTEND_SVCS',
      shares_answers: false,
      below_min_n: true,
      correlation: plainRow('ATTEND_SVCS', 0.2, undefined, 7),
    },
  ],
  similar_order: ['LONELY', 'HAPPY', 'ATTEND_SVCS'],
}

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

// The cross-country requests carry `by`; the ranked one filters to a country.
const tier: Routes = {
  '/data/meta.json': testMeta,
  '/data/variables.json': {
    variables: [
      sfiVariable,
      happyVariable,
      attendVariable,
      lonelyVariable,
      urbanVariable,
      todayVariable,
      incomeVariable,
    ],
  },
  '/data/v1/HAPPY/variable.json': happyDetail,
  '/health': okHealth,
  '/v1/correlations/pair': pairFixture,
  '/v1/correlations?': tableFixture,
  'against=INCOME_FEELINGS&by=country_code': pairAcross,
  '&by=country_code': acrossPlain,
  'filter=country_code%3A22': rankedPlain,
}

/** What a reader sees: textContent minus the <style> blocks Plot embeds. */
function visibleText(element: HTMLElement): string {
  const clone = element.cloneNode(true) as HTMLElement
  for (const node of clone.querySelectorAll('style, script')) node.remove()
  return clone.textContent ?? ''
}

/** A hover card's lines (TipCard.tsx: one element a line, the heading
 * first). */
function tipLines(tip: HTMLElement): (string | null)[] {
  return [...tip.children].map((line) => line.textContent)
}

/** The line under a chart: none since ADR-0024 (the note went with the
 * other pages' footnotes). */
function figureNote(chart: HTMLElement): string {
  return chart.closest('figure')?.querySelector(':scope > p:last-child')?.textContent ?? ''
}

afterEach(() => {
  vi.unstubAllGlobals()
  resetNegativePathCache()
})

const FOUR_COLUMNS = ['w', 'x', 'y', 'z'].map((key) => ({ key, label: key.toUpperCase() }))

/** A HeatTable's layout, faked for jsdom: the scroll box `width` wide,
 * header cell i spanning [100i, 100i + 100] (the sticky corner is cell
 * 0), a ResizeObserver that measures once; returns the box's scrollBy
 * spy and the undo. */
function fakeHeatLayout(width: number) {
  const rect = (left: number, span: number) =>
    ({
      left,
      right: left + span,
      width: span,
      top: 0,
      bottom: 20,
      height: 20,
      x: left,
      y: 0,
    }) as DOMRect
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  const rects = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: Element,
  ) {
    if (this.tagName !== 'TH') return rect(0, width)
    return rect([...(this.parentElement?.children ?? [])].indexOf(this) * 100, 100)
  })
  const clientWidth = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width)
  const scrollBy = vi.fn()
  HTMLElement.prototype.scrollBy = scrollBy
  return {
    scrollBy,
    restore: () => {
      rects.mockRestore()
      clientWidth.mockRestore()
      delete (HTMLElement.prototype as { scrollBy?: unknown }).scrollBy
    },
  }
}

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

const ruleLines = (figure: HTMLElement) =>
  figure.querySelectorAll('svg [aria-label="rule"] line').length

// --- All countries: the plain average of the countries (ADR-0020) ---

const POOLED_META = { pooled: 'average', countries: [1, 22] } as const

const pairPooled: PairResponse = {
  ...pairFixture,
  correlation: { ...pairFixture.correlation, n_countries: 2 },
  shares: {
    meta: { ...pairFixture.shares.meta, filters: {}, ...POOLED_META, countries: [1, 22] },
    rows: pairFixture.shares.rows.map((row) => ({ ...row, n_countries: 2 })),
  },
}

/** Pooled: LONELY was asked in one of the two countries only. */
const rankedPooled = testResponse(
  [
    { ...plainRow('LONELY', -0.48, undefined, 900), n_countries: 1 },
    { ...plainRow('ATTEND_SVCS', 0.28, undefined, 1800), n_countries: 2 },
  ],
  {
    outcome: 'HAPPY',
    stat: 'pearson_r',
    se_method: 'none',
    by: [],
    filters: {},
    adjusted: false,
    controls: [],
    model: null,
    min_n: 20,
    n_excluded: 0,
    dropped_overlap: {},
    ...POOLED_META,
    countries: [1, 22],
  },
)

const tablePooled: CorrelationsResponse = {
  ...tableFixture,
  meta: { ...tableFixture.meta, filters: {}, ...POOLED_META, countries: [1, 22] },
  pairs: tableFixture.pairs.map((pair) =>
    pair.correlation
      ? { ...pair, correlation: { ...pair.correlation, n_countries: pair.b === 'LONELY' ? 1 : 2 } }
      : pair,
  ),
}

const pooledPairRow = testResponse(
  [{ ...plainRow('INCOME_FEELINGS', 0.27, undefined, 120), n_countries: 2 }],
  {
    outcome: 'ATTEND_SVCS',
    stat: 'pearson_r',
    se_method: 'none',
    by: [],
    filters: {},
    min_n: 20,
    ...POOLED_META,
    countries: [1, 22],
  },
)

/** The pooled requests first: a route matches on its first needle. */
const pooledTier: Routes = {
  'pair?y=INCOME_FEELINGS&x=ATTEND_SVCS&wave=Y1&pooled=average': pairPooled,
  'outcome=HAPPY&wave=Y1&pooled=average': rankedPooled,
  'vars=ATTEND_SVCS&wave=Y1&pooled=average': tablePooled,
  'outcome=ATTEND_SVCS&wave=Y1&against=INCOME_FEELINGS&pooled=average': pooledPairRow,
  ...tier,
}

/** A release of four countries, one of which asked Loneliness: the server
 * ranks only questions asked in at least half of them (two), so its All
 * countries list is empty, and its meta says where it was asked. */
const rankedTooFew = testResponse([], {
  outcome: 'LONELY',
  stat: 'pearson_r',
  se_method: 'none',
  by: [],
  filters: {},
  adjusted: false,
  controls: [],
  model: null,
  min_n: 20,
  n_excluded: 0,
  dropped_overlap: {},
  pooled: 'average',
  countries: [1],
  min_countries: 2,
  n_excluded_coverage: 5,
})

const tooFewTier: Routes = {
  'outcome=LONELY&wave=Y1&pooled=average': rankedTooFew,
  ...tier,
  '/data/meta.json': {
    ...testMeta,
    countries: [
      ...testMeta.countries,
      { code: 9, name: 'Japan', iso3: 'JPN' },
      { code: 23, name: 'Sweden', iso3: 'SWE' },
    ],
  },
}

describe('All countries (ADR-0020)', () => {
  test('Where offers the average first; with no country in the URL, Compare two averages every country (ADR-0029)', async () => {
    const calls = mockFetch(pooledTier)
    const router = await renderAt('/correlates?a=ATTEND_SVCS&b=INCOME_FEELINGS')
    // The default, as on every other page: All countries, averaged.
    const figure = await screen.findByRole('img', {
      name: /, averaged over 2 countries: for each of 3 answers/,
    })
    const where = within(screen.getByRole('main')).getByLabelText('Where') as HTMLSelectElement
    expect([...where.options].slice(0, 2).map((option) => option.text)).toEqual([
      'All countries, averaged',
      'Each country side by side',
    ])
    expect(where.value).toBe('all')
    const request = calls.filter((url) => url.includes('/v1/correlations/pair')).pop() as string
    expect(request).toContain('pooled=average')
    expect(request).not.toContain('filter=country_code')
    expect(
      screen.getByText('Share of each column, % · 2023 · all countries (average of 2)'),
    ).toBeInTheDocument()
    // No second place control: the scope toggle is gone.
    expect(screen.queryByRole('group', { name: 'Where' })).toBeNull()
    // Under the grid, its key and nothing else (ADR-0024).
    expect(figureNote(figure)).toMatch(/^Share of each column/)
    // One country: written, as the Country select wrote it.
    fireEvent.change(where, { target: { value: '22' } })
    await waitFor(() => expect(router.state.location.searchStr).toBe('?a=ATTEND_SVCS&country=22'))
    await screen.findByRole('img', { name: /in United States: for each of 3 answers/ })
    // Back to the average: the URL forgets the default.
    fireEvent.change(where, { target: { value: 'all' } })
    await waitFor(() => expect(router.state.location.searchStr).toBe('?a=ATTEND_SVCS'))
  })

  test('Find related, All countries: the averaged list; a row asked in fewer countries says so', async () => {
    const calls = mockFetch(pooledTier)
    await renderAt('/correlates?view=related&outcome=HAPPY&country=all')
    const figure = await screen.findByRole('group', {
      name: /most strongly associated with it in all countries \(their average\)/,
    })
    expect(calls.some((url) => url.includes('outcome=HAPPY&wave=Y1&pooled=average'))).toBe(true)
    expect(
      screen.getByText('Correlation, −1 to 1 · 2023 · all countries (average of 2)'),
    ).toBeInTheDocument()
    // Its status reads the subtitle and counts questions (H3).
    expect(screen.getByText(/^Updated: What goes with/).textContent).toBe(
      'Updated: What goes with Happiness — correlation, −1 to 1 · 2023 · all countries (average of 2). 2 questions.',
    )
    const [lonely, attend] = within(figure).getAllByRole('button')
    fireEvent.focus(lonely as HTMLElement)
    // The n of an average is summed over its countries.
    expect(tipLines(within(figure).getByRole('tooltip'))).toEqual([
      'Loneliness',
      'Correlation: −0.48',
      'Based on 900 people who answered both',
      'Asked in 1 of 2 countries.',
    ])
    fireEvent.blur(lonely as HTMLElement)
    fireEvent.focus(attend as HTMLElement)
    expect(tipLines(within(figure).getByRole('tooltip'))).toEqual([
      'Service attendance',
      'Correlation: +0.28',
      'Based on 1,800 people who answered both',
    ])
  })

  test('Find related country by country, All countries: every country A–Z, none pinned', async () => {
    mockFetch(pooledTier)
    await renderAt('/correlates?view=related&outcome=HAPPY&country=all&scope=all')
    const matrix = await screen.findByRole('img', {
      name: /ranked for all countries \(their average\)/,
    })
    const headers = within(matrix).getAllByRole('columnheader')
    expect(headers.slice(1).map((th) => th.textContent)).toEqual(['Testland', 'United States'])
    expect(headers.some((th) => th.hasAttribute('data-highlight'))).toBe(false)
    expect(
      screen.getByText(
        'Correlation, −1 to 1 · 2023 · the 2 questions ranked for all countries, country by country',
      ),
    ).toBeInTheDocument()
  })

  test('Compare two country by country, All countries: nothing picked out; the strip reads the average', async () => {
    mockFetch(pooledTier)
    await renderAt('/correlates?a=ATTEND_SVCS&b=INCOME_FEELINGS&country=all&scope=all')
    const figure = await screen.findByRole('group', {
      name: /their correlation in each of 2 countries, strongest first, on a fixed scale from −1 to 1\. /,
    })
    expect(figure.innerHTML).not.toContain('var(--control-selected)')
    const strip = screen.getByText('Correlation', { selector: 'span' }).parentElement as HTMLElement
    expect(within(strip).getByText('+0.27')).toBeInTheDocument()
    expect(within(strip).getByText('All countries:')).toBeInTheDocument()
    expect(figure.querySelector('svg')?.textContent).toContain('All countries +0.27')
  })

  test('Compare several, All countries: the averaged table, coverage in the tooltips, a Countries column', async () => {
    mockFetch(pooledTier)
    await renderAt('/correlates?view=matrix&vars=HAPPY,LONELY,ATTEND_SVCS&country=all')
    const figure = await screen.findByRole('group', {
      name: /Correlations among 3 questions averaged over 2 countries/,
    })
    expect(
      screen.getByText('Correlation, −1 to 1 · 2023 · all countries (average of 2)'),
    ).toBeInTheDocument()
    const lonely = within(figure).getByRole('button', {
      name: 'Loneliness with Happiness, −0.52: see the two questions together',
    })
    fireEvent.focus(lonely)
    expect(tipLines(within(figure).getByRole('tooltip'))).toEqual([
      'Loneliness with Happiness',
      'Correlation: −0.52',
      'Based on 54 people who answered both',
      'Asked in 1 of 2 countries.',
    ])
    fireEvent.blur(lonely)
  })

  test('where an average over the countries stands, in words', () => {
    const countries = [
      ...testMeta.countries,
      { code: 25, name: 'China', iso3: 'CHN' },
      { code: 4, name: 'Egypt', iso3: 'EGY' },
      { code: 9, name: 'Japan', iso3: 'JPN' },
      { code: 23, name: 'Sweden', iso3: 'SWE' },
    ]
    const everyone = countries.map((country) => country.code)
    expect(pooledPlace(everyone, countries)).toBe('All countries (average of 6)')
    expect(pooledPlace(undefined, countries)).toBe('All countries (average of 6)')
    expect(pooledPlace([1, 22, 9, 23], countries)).toBe(
      '4 countries, averaged (not asked in China or Egypt)',
    )
    // More than three left out: the count alone.
    expect(pooledPlace([1, 22], countries)).toBe('2 countries, averaged')
    expect(pooledPlace([22], countries)).toBe('1 country, averaged')
    expect(averagedOver([1, 22, 9, 23], countries)).toBe('averaged over 4 countries')
    expect(coverageLine({ n_countries: 21 }, 23)).toBe('Asked in 21 of 23 countries.')
    expect(coverageLine({ n_countries: 23 }, 23)).toBeUndefined()
    expect(coverageLine({ n_countries: null }, 23)).toBeUndefined()
  })

  test('Find related, All countries, a question asked in fewer than half the countries: an empty state, no list', async () => {
    const calls = mockFetch(tooFewTier)
    const router = await renderAt('/correlates?view=related&outcome=LONELY&country=all')
    const title = await screen.findByText('No All countries list')
    const sentence = title.nextElementSibling as HTMLElement
    // The owner's words, with the server's numbers: where it was asked, of
    // how many, the rule, and what to do.
    expect(sentence.textContent).toBe(
      'Loneliness was asked in 1 of 4 countries. All countries lists include only questions asked in at least half of them — choose a country to see what goes with it.',
    )
    expect(sentence.querySelector('em')?.textContent).toBe('Loneliness')
    // An empty state in the list's place: no chart, no note under one, no
    // data table — and the question can still be changed.
    const main = screen.getByRole('main')
    expect(main.querySelector('figure')).toBeNull()
    expect(visibleText(main)).not.toContain("Weighted so each country's sample")
    expect(screen.getByRole('button', { name: 'Question: Loneliness' })).toBeInTheDocument()
    expect(screen.getByLabelText('Where')).toHaveValue('all')
    // Country by country follows the list: the same words, and no request
    // for a table of nothing.
    fireEvent.change(screen.getByLabelText('Where'), { target: { value: 'each' } })
    await waitFor(() => expect(router.state.location.searchStr).toContain('scope=all'))
    expect(screen.getByText('No All countries list')).toBeInTheDocument()
    expect(screen.queryByText('Nothing ranked')).toBeNull()
    expect(calls.some((url) => url.includes('by=country_code'))).toBe(false)
    // Choosing a country brings that country's list: the rule is about
    // All countries lists only.
    fireEvent.change(within(main).getByLabelText('Where'), { target: { value: '22' } })
    await waitFor(() => expect(router.state.location.searchStr).not.toContain('scope='))
    await screen.findByRole('group', {
      name: /^Loneliness: the 2 questions most strongly associated with it in United States/,
    })
    expect(screen.queryByText('No All countries list')).toBeNull()
  })

  test('the empty state is for that one case: the server’s rule, the server’s numbers', () => {
    const meta = { min_countries: 12, countries: [1, 2, 5, 6, 9, 17, 20, 22, 23] }
    expect(askedInTooFew({ meta, rows: [] })).toBe(9)
    expect(tooFewCountries(9, 23)).toBe(
      ' was asked in 9 of 23 countries. All countries lists include only questions asked in at least half of them — choose a country to see what goes with it.',
    )
    // A list, however short, is a list.
    expect(askedInTooFew({ meta, rows: [plainRow('HAPPY', 0.3)] })).toBeUndefined()
    // Asked in enough countries, and still nothing ranked: another matter.
    const twelve = Array.from({ length: 12 }, (_, index) => index + 1)
    expect(askedInTooFew({ meta: { ...meta, countries: twelve }, rows: [] })).toBeUndefined()
    // One country's sweep, or a list of named questions, carries no rule.
    expect(
      askedInTooFew({ meta: { min_countries: null, countries: null }, rows: [] }),
    ).toBeUndefined()
    expect(askedInTooFew({ meta: {}, rows: [] })).toBeUndefined()
    // Asked nowhere at all: said as it is.
    expect(askedInTooFew({ meta: { min_countries: 12, countries: [] }, rows: [] })).toBe(0)
  })
})

// --- Midyear: reachable, and paired with 2023 or 2024 (ADR-0020) ----------

const timeMediaVariable: VariableSummary = {
  ...attendVariable,
  name: 'TIME_MEDIA',
  display_name: 'Daily social media time',
  family: 'midyear',
  subfamily: null,
  waves_available: ['MY'],
  min: 1,
  max: 5,
}

const midyearTier: Routes = {
  ...tier,
  '/data/variables.json': {
    variables: [
      sfiVariable,
      happyVariable,
      attendVariable,
      lonelyVariable,
      urbanVariable,
      todayVariable,
      incomeVariable,
      timeMediaVariable,
    ],
  },
}

/** The row note at Midyear as a reader hears it: its inline choice of
 * year read as the year chosen, "[2023]". */
function noteSentence(): string {
  const select = screen.getByRole('combobox', {
    name: 'Year of the other answers',
  }) as HTMLSelectElement
  const note = select.closest('p') as HTMLElement
  const clone = note.cloneNode(true) as HTMLElement
  clone.querySelector('select')?.replaceWith(`[${select.value === 'Y2' ? '2024' : '2023'}]`)
  return (clone.textContent ?? '').replace(/\s+/g, ' ').trim()
}

describe('Midyear (ADR-0020)', () => {
  test('the Midyear chip is open; chosen, Compare two takes a midyear question beside 2023 answers', async () => {
    const calls = mockFetch(midyearTier)
    const router = await renderAt('/correlates?country=22')
    await screen.findByRole('img', { name: /Life evaluation today and Feelings about household/ })
    const wave = screen.getByRole('group', { name: 'Year' })
    expect(within(wave).getByLabelText('Midyear')).toBeEnabled()
    expect(screen.queryByRole('combobox', { name: 'Year of the other answers' })).toBeNull()
    fireEvent.click(within(wave).getByText('Midyear', { exact: true }))
    await waitFor(() =>
      expect(router.state.location.searchStr).toBe('?a=TIME_MEDIA&wave=MY&country=22'),
    )
    expect(
      screen.getByText(
        'Daily social media time, from the midyear survey, took the place of Life evaluation today.',
      ),
    ).toHaveAttribute('role', 'status')
    // No second row of year buttons: the choice is in the note's sentence,
    // worded for the country on screen (every US midyear respondent
    // answered inside the Wave 2 interview).
    expect(screen.getByRole('combobox', { name: 'Year of the other answers' })).toHaveValue('Y1')
    expect(noteSentence()).toBe(
      'The other question uses the same people’s [2023] answers, given about 12 months earlier.',
    )
    await screen.findByRole('img', { name: /Daily social media time and Feelings about/ })
    const request = calls.filter((url) => url.includes('/v1/correlations/pair')).pop() as string
    expect(request).toContain('y=INCOME_FEELINGS&x=TIME_MEDIA&wave=MY')
    expect(request).toContain('other_wave=Y1')
    expect(
      screen.getByText(
        'Share of each column, % · Midyear survey, with 2023 answers from the same people · United States',
      ),
    ).toBeInTheDocument()
    // The other wave's question wears its year: on its trigger, its axis.
    expect(
      screen.getByRole('button', {
        name: 'Second question: Feelings about household income, 2023 answers',
      }),
    ).toHaveTextContent('2023')
    expect(
      screen.getByRole('button', { name: 'First question: Daily social media time' }),
    ).toBeVisible()
  })

  test('2024 answers: the note’s choice switches the request, the note and the subtitle', async () => {
    const calls = mockFetch(midyearTier)
    const router = await renderAt('/correlates?a=TIME_MEDIA&wave=MY&country=22')
    await screen.findByRole('img', { name: /Daily social media time and Feelings about/ })
    const other = screen.getByRole('combobox', { name: 'Year of the other answers' })
    fireEvent.change(other, { target: { value: 'Y2' } })
    await waitFor(() => expect(router.state.location.searchStr).toContain('other=Y2'))
    await waitFor(() =>
      expect(
        calls.some((url) => url.includes('/v1/correlations/pair') && url.includes('other_wave=Y2')),
      ).toBe(true),
    )
    expect(noteSentence()).toBe(
      'The other question uses the same people’s [2024] answers, from the same interview.',
    )
    expect(
      await screen.findByText(
        'Share of each column, % · Midyear survey, with 2024 answers from the same people · United States',
      ),
    ).toBeInTheDocument()
  })

  test('back to 2023 with a midyear question in view: the default takes its place, the line says so', async () => {
    mockFetch(midyearTier)
    const router = await renderAt('/correlates?a=TIME_MEDIA&wave=MY&country=22')
    await screen.findByRole('img', { name: /Daily social media time and Feelings about/ })
    const wave = screen.getByRole('group', { name: 'Year' })
    fireEvent.click(within(wave).getByText('2023', { exact: true }))
    await waitFor(() => expect(router.state.location.searchStr).toBe('?country=22'))
    expect(
      screen.getByText(
        'Daily social media time was asked only in the midyear survey, so Life evaluation today took its place.',
      ),
    ).toBeInTheDocument()
  })

  test('picking a midyear question at 2023 switches to Midyear; the picker tags it', async () => {
    mockFetch(midyearTier)
    const router = await renderAt('/correlates?view=related&outcome=HAPPY&country=22')
    await screen.findByRole('group', { name: /most strongly associated with it/ })
    fireEvent.click(screen.getByRole('button', { name: 'Question: Happiness' }))
    const picker = screen.getByRole('dialog', { name: 'Question' })
    fireEvent.change(within(picker).getByRole('searchbox'), { target: { value: 'social' } })
    const option = within(picker).getByRole('option', { name: 'Daily social media time, Midyear' })
    expect(option).not.toHaveAttribute('aria-disabled')
    fireEvent.click(option)
    await waitFor(() =>
      expect(router.state.location.searchStr).toBe(
        '?view=related&outcome=TIME_MEDIA&wave=MY&country=22',
      ),
    )
    // Only what changed: the note under the row says whose answers and when.
    expect(
      screen.getByText(
        'Daily social media time is a midyear question, so the page switched to Midyear.',
      ),
    ).toBeInTheDocument()
  })

  test('Find related at Midyear ranks other waves’ questions; the note, not each row, names their year', async () => {
    const calls = mockFetch(midyearTier)
    await renderAt('/correlates?view=related&outcome=TIME_MEDIA&wave=MY&country=22')
    const figure = await screen.findByRole('group', { name: /most strongly associated with it/ })
    const request = calls.find((url) => url.includes('/v1/correlates')) as string
    expect(request).toContain('outcome=TIME_MEDIA&wave=MY')
    expect(request).toContain('other_wave=Y1')
    const svgText = figure.querySelector('svg')?.textContent ?? ''
    expect(svgText).toContain('Loneliness')
    expect(svgText).not.toContain('(2023)')
    expect(noteSentence()).toBe(
      'The other questions use the same people’s [2023] answers, given about 12 months earlier.',
    )
    expect(
      screen.getByText(
        'Correlation, −1 to 1 · Midyear survey, with 2023 answers from the same people · United States',
      ),
    ).toBeInTheDocument()
    // Its picker tags the others by their answers' year.
    fireEvent.click(screen.getByRole('button', { name: 'Question: Daily social media time' }))
    const picker = screen.getByRole('dialog', { name: 'Question' })
    fireEvent.change(within(picker).getByRole('searchbox'), { target: { value: 'lonel' } })
    expect(
      within(picker).getByRole('option', { name: 'Loneliness, 2023 answers' }),
    ).toBeInTheDocument()
  })

  test('a link to a midyear question at 2023 lands at Midyear', async () => {
    mockFetch(midyearTier)
    const router = await renderAt('/correlates?a=TIME_MEDIA')
    await waitFor(() => expect(router.state.location.searchStr).toBe('?a=TIME_MEDIA&wave=MY'))
  })
})

describe('Correlates view', () => {
  test('a first visit lands on Compare two with the default pair, one chart and no causes', async () => {
    const calls = mockFetch(tier)
    await renderAt('/correlates')
    await screen.findByRole('img', {
      name: /Life evaluation today and Feelings about household income/,
    })
    const main = screen.getByRole('main')
    // The lede, the switcher right under it, the view's purpose in a line.
    expect(screen.getByText('See how answers to different questions go together.')).toBeVisible()
    const views = screen.getByRole('group', { name: 'View' })
    expect(
      within(views)
        .getAllByRole('radio')
        .map((radio) => radio.closest('label')?.textContent),
    ).toEqual(['Compare two', 'Compare several', 'Find related'])
    expect(within(views).getByLabelText('Compare two')).toBeChecked()
    expect(
      screen.getByText(
        'Pick two questions to see how people’s answers to one line up with their answers to the other.',
      ),
    ).toBeVisible()
    // The view's own pickers, named by their role; no page-level picker.
    expect(
      screen.getByRole('button', { name: 'First question: Life evaluation today' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Second question: Feelings about household income' }),
    ).toBeInTheDocument()
    expect(screen.queryByLabelText('Topic')).toBeNull()
    expect(screen.queryByLabelText('Measure')).toBeNull()
    expect(screen.queryByLabelText('Or search')).toBeNull()
    // The pair: the second question on the rows (the API's y), the first on the columns.
    const pair = calls.find((url) => url.includes('/v1/correlations/pair')) as string
    expect(pair).toContain('y=INCOME_FEELINGS&x=WB_TODAY&wave=Y1&pooled=average')
    expect(pair).not.toContain('filter=country_code')
    expect(calls.some((url) => url.includes('/v1/correlates'))).toBe(false)
    // No cause-and-effect reminder anywhere on the page.
    expect(visibleText(main)).not.toMatch(/cause|Associations, not/i)
    // All countries by default, as on every other page (ADR-0029).
    expect(within(main).getByLabelText('Where')).toHaveValue('all')
  })

  test('Find related: a ranked list of questions with no interval anywhere', async () => {
    const calls = mockFetch(tier)
    await renderAt('/correlates?view=related&outcome=HAPPY&country=22')
    const figure = await screen.findByRole('group', { name: /most strongly associated with it/ })
    expect(
      screen.getByText(
        'Pick one question to find the other questions whose answers rise or fall most closely with it, strongest first. Select any row to see the two side by side.',
      ),
    ).toBeVisible()
    expect(screen.getByRole('button', { name: 'Question: Happiness' })).toBeInTheDocument()
    // Rows are questions, named from the catalog, strongest first, signed.
    const svgText = figure.querySelector('svg')?.textContent ?? ''
    expect(svgText).toContain('Loneliness')
    expect(svgText).toContain('Service attendance')
    expect(svgText).toContain('−0.52')
    expect(svgText).toContain('+0.31')
    expect(svgText.indexOf('Loneliness')).toBeLessThan(svgText.indexOf('Service attendance'))
    // Signed hues, token-only; one rule (zero), no CI whiskers.
    expect(figure.innerHTML).toContain('var(--div-neg-mark)')
    expect(figure.innerHTML).toContain('var(--div-pos-mark)')
    expect(figure.innerHTML).not.toMatch(/#[0-9a-f]{6}/i)
    expect(ruleLines(figure)).toBe(1)
    expect(screen.getByText('What goes with Happiness')).toBeInTheDocument()
    expect(screen.getByText('Correlation, −1 to 1 · 2023 · United States')).toBeInTheDocument()
    const ticks = [...figure.querySelectorAll('[aria-label="x-axis tick label"] text')].map(
      (node) => node.textContent,
    )
    expect(ticks).toEqual(['−1', '−0.5', '0', '0.5', '1'])
    // No dot key above the list (review L6): the axis ends carry the
    // direction, in answers — "higher answers to", never "a higher" (L2).
    // "higher" and "lower" set apart: bold italic tspans in ink under the
    // axis (so the PNG carries them).
    expect(screen.queryByText(/^Goes with a/)).toBeNull()
    // (Each end may wrap: read its lines as words.)
    const ends = [...figure.querySelectorAll('g[aria-description="axis end"] text')].map((node) => {
      const lines = [...node.querySelectorAll(':scope > tspan')]
      return (lines.length > 0 ? lines : [node]).map((line) => line.textContent).join(' ')
    })
    // Both questions named (G9): the one in each row, and the one asked.
    expect(ends).toEqual([
      '← higher answers to the question in the row go with lower answers to Happiness',
      'higher answers to the question in the row go with higher answers to Happiness →',
    ])
    expect(svgText).not.toMatch(/with a (higher|lower)/)
    const turns = [...figure.querySelectorAll('g[aria-description="axis end"] tspan[font-style]')]
    expect(turns.map((node) => node.textContent)).toEqual(['higher', 'lower', 'higher', 'higher'])
    // The same words above the list, where its first rows are read.
    expect(
      screen.getAllByText(/the question in the row go with/, { selector: 'span' }).length,
    ).toBeGreaterThan(0)
    for (const node of turns) {
      expect(node.getAttribute('font-style')).toBe('italic')
      expect(node.getAttribute('font-weight')).toBe('600')
      expect(node.getAttribute('fill')).toBe('var(--ink)')
    }
    // Every row is a real button (label and dot alike); its hover card
    // is the question, then the value — never the n.
    const rowButtons = within(figure).getAllByRole('button')
    expect(rowButtons.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Loneliness, −0.52: see it beside Happiness',
      'Service attendance, +0.31: see it beside Happiness',
    ])
    fireEvent.focus(rowButtons[0] as HTMLElement)
    expect(tipLines(within(figure).getByRole('tooltip'))).toEqual([
      'Loneliness',
      'Correlation: −0.52',
      'Based on 54 people who answered both',
    ])
    fireEvent.blur(rowButtons[0] as HTMLElement)
    const text = visibleText(screen.getByRole('main'))
    // One note under the chart, and nothing else: no interval clause, no
    // Methods link, not how many went unranked (ADR-0020).
    expect(figureNote(figure)).toBe('')
    expect(text).not.toContain('Dots are point estimates')
    expect(text).not.toMatch(/not ranked|respondents are/)
    expect(text).not.toContain('95%')
    expect(text).not.toMatch(/adjusted|accounting for|model card|standard deviation|cause/i)
    // One chart on screen: the matrix waits for its own scope.
    expect(screen.queryByRole('img', { name: /as a matrix/ })).toBeNull()
    const correlates = calls.filter((url) => url.includes('/v1/correlates'))
    expect(correlates).toHaveLength(1)
    expect(correlates[0]).toContain('outcome=HAPPY')
    expect(correlates[0]).toContain('filter=country_code%3A22')
    expect(correlates[0]).not.toContain('adjusted')
    expect(screen.getByLabelText('Where')).toHaveValue('22')
    // No data table (ADR-0022), and no weight code anywhere (review M6).
    expect(screen.queryByText('Data table')).toBeNull()
    expect(screen.queryByRole('table')).toBeNull()
    expect(text).not.toContain('w_c1')
  })

  test('Find related in every country: the ranked questions across countries, the chosen one pinned first', async () => {
    const calls = mockFetch(tier)
    const router = await renderAt('/correlates?view=related&outcome=HAPPY&country=22')
    await screen.findByRole('group', { name: /most strongly associated with it/ })
    fireEvent.change(screen.getByLabelText('Where'), { target: { value: 'each' } })
    await waitFor(() => expect(router.state.location.searchStr).toContain('scope=all'))
    const matrix = await screen.findByRole('img', { name: /as a matrix/ })
    // The ranked chart has left the page: one chart at a time.
    expect(screen.queryByRole('group', { name: /most strongly associated with it/ })).toBeNull()
    expect(screen.getByText('What goes with Happiness, country by country')).toBeInTheDocument()
    const table = within(matrix).getByRole('table')
    const headers = within(table).getAllByRole('columnheader')
    expect(headers.map((th) => th.textContent)).toEqual([
      'Question ↓ · country →',
      'United States',
      'Testland',
    ])
    expect(headers[1]).toHaveAttribute('data-highlight')
    // Every cell shows its value; the one few people are behind wears an
    // asterisk and a dashed outline, and its tooltip says so — no n.
    const cells = within(table).getAllByRole('cell')
    expect(cells.map((cell) => cell.textContent)).toEqual([
      '−0.40',
      '−0.52',
      '+0.05*, few people',
      '+0.31',
    ])
    expect(cells[2]).toHaveAttribute('data-flagged')
    expect(cells[2]?.getAttribute('style')).toContain('var(--div-')
    fireEvent.pointerEnter(cells[2] as HTMLElement)
    const lines = tipLines(within(matrix).getByRole('tooltip'))
    // The asterisk's words follow how few people answered both.
    expect(lines).toEqual([
      'Service attendance · United States',
      'Correlation: +0.05*',
      'Based on 7 people who answered both',
      '* few people (Correlates’ own rule)',
    ])
    const tip = lines.join('\n')
    expect(tip).not.toMatch(/Few people|less reliable/)
    expect(tip).not.toMatch(/n =|Too few/)
    fireEvent.pointerLeave(cells[2] as HTMLElement)
    expect(within(matrix).getByText('* few people (Correlates’ own rule)')).toBeInTheDocument()
    expect(figureNote(matrix)).toBe('')
    // The legend's turning words, in <em>.
    const legendWords = within(matrix).getByText(
      (_, node) =>
        node?.tagName === 'SPAN' &&
        node.textContent ===
          'rust: goes with lower answers to Happiness · teal: goes with higher answers to Happiness',
    )
    expect([...legendWords.querySelectorAll('em')].map((node) => node.textContent)).toEqual([
      'lower',
      'higher',
    ])
    expect(within(matrix).queryByText(/— too few/)).toBeNull()
    const correlates = calls.filter((url) => url.includes('/v1/correlates'))
    expect(correlates).toHaveLength(2)
    expect(correlates[1]).toContain('against=LONELY&against=ATTEND_SVCS&by=country_code')
  })

  test('a cell with no estimate is a plain dash that says so — never an asterisk', async () => {
    const empty = { ...plainRow('ATTEND_SVCS', 0.05, 22, 0), estimate: null }
    mockFetch({
      ...tier,
      '&by=country_code': {
        ...acrossPlain,
        rows: [...acrossPlain.rows.slice(0, 3), empty],
      },
    })
    await renderAt('/correlates?view=related&outcome=HAPPY&scope=all&country=22')
    const matrix = await screen.findByRole('img', { name: /as a matrix/ })
    const cell = within(matrix).getAllByRole('cell')[2] as HTMLElement
    expect(cell).toHaveTextContent('—, no estimate')
    expect(cell).not.toHaveAttribute('data-flagged')
    fireEvent.pointerEnter(cell)
    expect(within(matrix).getByRole('tooltip')).toHaveTextContent(
      'No estimate: too few people answered both.',
    )
  })

  test('old links land on the right view: the ranked list, the matrix, the old pair', async () => {
    mockFetch(tier)
    await renderAt('/correlates?outcome=HAPPY&view=ranked&country=22')
    expect(
      await screen.findByRole('group', { name: /most strongly associated with it/ }),
    ).toBeInTheDocument()
    expect(screen.getByLabelText('Find related')).toBeChecked()
    expect(screen.queryByText(/were invalid/)).toBeNull()
    await renderAt('/correlates?outcome=HAPPY&view=countries&country=22')
    expect(await screen.findByRole('img', { name: /as a matrix/ })).toBeInTheDocument()
    await renderAt('/correlates?outcome=HAPPY&view=pair&x=ATTEND_SVCS&country=22')
    expect(
      await screen.findByRole('img', { name: /Service attendance and Happiness in United States/ }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'First question: Service attendance' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Second question: Happiness' })).toBeVisible()
  })

  test('Compare two: a column-percent heat grid under bars of who gave each answer', async () => {
    const calls = mockFetch(tier)
    await renderAt('/correlates?a=ATTEND_SVCS&b=INCOME_FEELINGS&country=22')
    const figure = await screen.findByRole('img', {
      name: /Service attendance and Feelings about household income in United States: for each of 3 answers/,
    })
    // The rows' people on the columns' answers: the second on the rows.
    const pair = calls.find((url) => url.includes('/v1/correlations/pair')) as string
    expect(pair).toContain('y=INCOME_FEELINGS&x=ATTEND_SVCS&wave=Y1&filter=country_code%3A22')
    const caption = figure.closest('figure')?.querySelector('figcaption') as HTMLElement
    expect(
      within(caption).getByText('Service attendance and Feelings about household income'),
    ).toBeInTheDocument()
    expect(screen.getByText('Share of each column, % · 2023 · United States')).toBeInTheDocument()
    // The header: the correlation strip alone. Where is chosen outside
    // the figure, under the shared control row, as in Find related.
    const strip = screen.getByText(/^Correlation/, { selector: 'span' })
      .parentElement as HTMLElement
    expect(within(strip).getByText('+0.31')).toBeInTheDocument()
    // What a correlation is, beside its name; the scale's ends in words,
    // as Find related's (F12) — and still no strength word.
    expect(strip).toHaveTextContent(
      'Correlation — how closely two answers rise and fall together, from −1 to +1',
    )
    // Both questions named (G9).
    expect(strip.textContent).toMatch(
      /← higher answers to .+ go with lower answers to Service attendance/,
    )
    expect(strip.textContent).toMatch(
      /higher answers to .+ go with higher answers to Service attendance →/,
    )
    expect(strip.textContent).not.toMatch(/weak|strong|moderate/)
    const where = screen.getByLabelText('Where') as HTMLSelectElement
    expect(where.value).toBe('22')
    expect(figure.contains(where)).toBe(false)
    const shared = screen.getByRole('group', { name: 'Year' })
    expect(shared.compareDocumentPosition(where) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // The legend: how to read it, the fixed bins, and the asterisk.
    const key = screen.getByText('Share of each column (columns add to 100%)')
    expect(screen.getByText('* few people (Correlates’ own rule)')).toBeInTheDocument()
    // Its nine steps, the grid's own ramp, each over the bin it starts at.
    const swatches = [...(key.parentElement as HTMLElement).querySelectorAll('span[style]')]
    expect(swatches.map((swatch) => swatch.getAttribute('style'))).toEqual(
      SHARE_RAMP.map((token) => `background: ${token};`),
    )
    expect(swatches.map((swatch) => swatch.nextElementSibling?.textContent)).toEqual([
      '0',
      '5',
      '10',
      '20',
      '30',
      '45',
      '60',
      '75',
      '90%+',
    ])
    // One SVG: the bars, the grid and every label (so the PNG carries them).
    const svgs = figure.querySelectorAll('svg')
    expect(svgs).toHaveLength(1)
    const svg = svgs[0] as SVGSVGElement
    // A wrapped label is one <text> of <tspan> lines: read it as words.
    const texts = [...svg.querySelectorAll('text')].map((node) => {
      const lines = [...node.querySelectorAll('tspan')].map((line) => line.textContent ?? '')
      return lines.length > 0 ? lines.join(' ') : (node.textContent ?? '')
    })
    // Columns left to right in aligned order; rows with the most at the top.
    const at = (label: string) => texts.findIndex((text) => text.includes(label))
    // The answers label the columns twice (F12): over the grid, under the
    // bars, so they are on screen with the first rows — and under it.
    expect(texts.filter((text) => text === 'Never')).toHaveLength(2)
    expect(texts.filter((text) => text === 'Weekly')).toHaveLength(2)
    expect(at('Never')).toBeLessThan(at('Feelings about household income'))
    expect(texts.lastIndexOf('Never')).toBeGreaterThan(at('Finding it very difficult'))
    expect(at('Never')).toBeLessThan(at('Sometimes'))
    expect(at('Sometimes')).toBeLessThan(at('Weekly'))
    expect(at('Living comfortably')).toBeLessThan(at('Finding it very difficult'))
    expect(texts).toContain('Share of people who gave each answer to Service attendance')
    expect(texts).toContain('Feelings about household income')
    expect(texts).toContain('Service attendance')
    // Each bar's share, and each cell's share of its column — few people:
    // an asterisk. Every column adds to 100%.
    for (const label of ['30%', '40%', '50%', '15%*', '5%*', '10%*']) {
      expect(texts).toContain(label)
    }
    // Tints from the sequential ramp only, a flagged cell outlined in dashes.
    expect(svg.innerHTML).toContain('var(--seq-')
    expect(svg.innerHTML).toContain('stroke-dasharray="3,2"')
    expect(svg.innerHTML).not.toMatch(/#[0-9a-f]{6}/i)
    // Right under the grid, its key — no note after it (ADR-0024), no
    // column explanation, no causes.
    const main = visibleText(screen.getByRole('main'))
    expect(figure.nextElementSibling?.textContent).toMatch(/^Share of each column/)
    expect(figureNote(figure)).toMatch(/^Share of each column/)
    expect(main).not.toContain('Each column is the people')
    expect(main).not.toContain('Hover a cell for its 95% confidence interval')
    expect(main).not.toMatch(/cause/i)
    expect(screen.queryByRole('link', { name: 'How these numbers are made' })).toBeNull()
    // The screen-reader summary ends on the stars, then where every number is.
    expect(figure.getAttribute('aria-label')).toMatch(
      / \d+ cells are starred: few people\. Every number, with its 95% CI and n, is in the CSV \(Download\)\.$/,
    )
  })

  test('Compare two in every country: the pair’s correlation in each, the chosen one picked out', async () => {
    const calls = mockFetch(pooledTier)
    const router = await renderAt('/correlates?a=ATTEND_SVCS&b=INCOME_FEELINGS&country=22')
    await screen.findByRole('img', {
      name: /Service attendance and Feelings about household income in/,
    })
    fireEvent.change(screen.getByLabelText('Where'), { target: { value: 'each' } })
    await waitFor(() => expect(router.state.location.searchStr).toContain('scope=all'))
    const figure = await screen.findByRole('group', {
      name: /their correlation in each of 2 countries/,
    })
    // Only this chart: the grid has left.
    expect(screen.queryByText('Share of each column (columns add to 100%)')).toBeNull()
    expect(screen.getByText('Correlation, −1 to 1 · 2023 · country by country')).toBeInTheDocument()
    const request = calls.find((url) => url.includes('by=country_code')) as string
    expect(request).toContain('outcome=ATTEND_SVCS&wave=Y1&against=INCOME_FEELINGS&by=country_code')
    // Strongest first; Testland rests on few people.
    const svgText = figure.querySelector('svg')?.textContent ?? ''
    expect(svgText.indexOf('United States')).toBeLessThan(svgText.indexOf('Testland'))
    expect(svgText).toContain('+0.12*')
    const ticks = [...figure.querySelectorAll('[aria-label="x-axis tick label"] text')].map(
      (node) => node.textContent,
    )
    expect(ticks).toEqual(['−1', '−0.5', '0', '0.5', '1'])
    expect(figure.innerHTML).toContain('var(--control-selected)')
    // The axis ends' turning words, set apart in the SVG itself.
    expect(
      [...figure.querySelectorAll('g[aria-description="axis end"] tspan[font-style="italic"]')].map(
        (node) => node.textContent,
      ),
    ).toEqual(['higher', 'lower', 'higher', 'higher'])
    // The All countries average as a labelled rule, whatever country is
    // chosen (the zero rule is the other).
    expect(ruleLines(figure)).toBe(2)
    expect(svgText).toContain('All countries +0.27')
    expect(figure.getAttribute('aria-label')).toContain(
      'A dashed line marks the All countries average, +0.27.',
    )
    // The strip still reads the chosen country's correlation, and names it.
    const strip = screen.getByText('Correlation', { selector: 'span' }).parentElement as HTMLElement
    expect(within(strip).getByText('+0.31')).toBeInTheDocument()
    expect(within(strip).getByText('United States:')).toBeInTheDocument()
  })

  test('Compare two country by country: a country that was not asked has no row', async () => {
    mockFetch({
      ...pooledTier,
      'against=INCOME_FEELINGS&by=country_code': {
        ...pairAcross,
        rows: pairAcross.rows.map((row) =>
          row.group['country_code'] === 1 ? { ...row, estimate: null, n: 0, sum_w: 0 } : row,
        ),
      },
    })
    await renderAt('/correlates?a=ATTEND_SVCS&b=INCOME_FEELINGS&scope=all')
    const figure = await screen.findByRole('group', {
      name: /their correlation in each of 1 countries/,
    })
    expect(figure.querySelector('svg')?.textContent ?? '').not.toContain('Testland')
  })

  test('Compare two: no data table — the summary speaks for the grid, its cards for each number', async () => {
    mockFetch(tier)
    await renderAt('/correlates?a=ATTEND_SVCS&b=INCOME_FEELINGS')
    const figure = await screen.findByRole('img', { name: /each column adding to 100%/ })
    const holder = figure.closest('figure') as HTMLElement
    expect(within(holder).queryByText('Data table')).toBeNull()
    expect(within(holder).queryByRole('table')).toBeNull()
    expect(figure.getAttribute('aria-label')).not.toMatch(/data table/)
    // The correlation is in the summary; every share is in the grid.
    expect(figure.getAttribute('aria-label')).toContain(
      `Correlation ${formatEstimate(pairFixture.correlation.estimate, 'pearson_r')}.`,
    )
  })

  test('Swap keeps to the last picker’s line: one no-wrap group with the "?" (review L3)', async () => {
    mockFetch(tier)
    await renderAt('/correlates')
    await screen.findByRole('img', { name: /Life evaluation today and Feelings about household/ })
    const swap = screen.getByRole('button', { name: /Swap/ })
    const group = swap.parentElement as HTMLElement
    expect(within(group).getByRole('button', { name: /^Second question:/ })).toBeInTheDocument()
    expect(group.textContent).toMatch(/\?⇄ Swap$/)
  })

  test('Compare two: pick either question, and Swap exchanges the two', async () => {
    mockFetch(tier)
    const router = await renderAt('/correlates')
    await screen.findByRole('img', {
      name: /Life evaluation today and Feelings about household income/,
    })
    fireEvent.click(screen.getByRole('button', { name: 'Swap' }))
    await waitFor(() => expect(router.state.location.searchStr).toBe('?a=INCOME_FEELINGS'))
    expect(
      await screen.findByRole('button', {
        name: 'First question: Feelings about household income',
      }),
    ).toBeInTheDocument()
    // The picker: the second question's panel, a question from its topic.
    fireEvent.click(screen.getByRole('button', { name: 'Second question: Life evaluation today' }))
    const dialog = screen.getByRole('dialog', { name: 'Second question' })
    fireEvent.change(within(dialog).getByRole('searchbox'), { target: { value: 'happi' } })
    fireEvent.click(within(dialog).getByRole('option', { name: 'Happiness' }))
    await waitFor(() => expect(router.state.location.searchStr).toBe('?a=INCOME_FEELINGS&b=HAPPY'))
  })

  test('Compare two says why when the two questions cannot be set side by side', async () => {
    mockFetch(tier)
    await renderAt('/correlates?a=URBAN_RURAL&b=HAPPY')
    expect(await screen.findByText(/is a set of categories with no order/)).toBeInTheDocument()
    await renderAt('/correlates?a=HAPPY&b=HAPPY')
    expect(await screen.findByText(/The two questions are the same one/)).toBeInTheDocument()
    // A score and its own question: said before asking, once its components are known.
    const calls = mockFetch({ ...tier, '/data/v1/sfi/variable.json': sfiDetail })
    await renderAt('/correlates?a=sfi&b=HAPPY')
    expect(
      await screen.findByText(
        /are built from the same answers, so they go together by construction/,
      ),
    ).toBeInTheDocument()
    expect(calls.some((url) => url.includes('/v1/correlations/pair?y=HAPPY&x=sfi'))).toBe(false)
  })

  test('a Find related row opens Compare two with the question first and the row second', async () => {
    mockFetch(tier)
    const router = await renderAt('/correlates?view=related&outcome=HAPPY&country=22')
    const figure = await screen.findByRole('group', { name: /most strongly associated with it/ })
    fireEvent.click(within(figure).getByRole('button', { name: /^Service attendance/ }))
    await waitFor(() =>
      expect(router.state.location.searchStr).toBe('?a=HAPPY&b=ATTEND_SVCS&country=22'),
    )
    expect(
      await screen.findByRole('img', { name: /Happiness and Service attendance in/ }),
    ).toBeInTheDocument()
  })

  test('state carries across views: Find related’s question seeds Compare two, and back', async () => {
    mockFetch(tier)
    const router = await renderAt('/correlates?a=HAPPY&b=LONELY&country=22')
    await screen.findByRole('img', { name: /Happiness and Loneliness in/ })
    fireEvent.click(screen.getByLabelText('Find related'))
    await waitFor(() =>
      expect(router.state.location.searchStr).toBe(
        '?view=related&b=LONELY&outcome=HAPPY&country=22',
      ),
    )
    expect(
      await screen.findByRole('group', { name: /Happiness: the 2 questions most strongly/ }),
    ).toBeInTheDocument()
    // A new question here becomes Compare two's first.
    fireEvent.click(screen.getByRole('button', { name: 'Question: Happiness' }))
    const dialog = screen.getByRole('dialog', { name: 'Question' })
    fireEvent.change(within(dialog).getByRole('searchbox'), { target: { value: 'attend' } })
    fireEvent.click(within(dialog).getByRole('option', { name: 'Service attendance' }))
    await waitFor(() => expect(router.state.location.searchStr).toContain('outcome=ATTEND_SVCS'))
    fireEvent.click(screen.getByLabelText('Compare two'))
    await waitFor(() =>
      expect(router.state.location.searchStr).toBe('?a=ATTEND_SVCS&b=LONELY&country=22'),
    )
  })

  test('the ranking’s overlap is not spelled out under the chart', async () => {
    mockFetch({
      ...tier,
      'filter=country_code%3A22': {
        ...rankedPlain,
        meta: { ...rankedPlain.meta, dropped_overlap: { HAPPY_ITEM: 'sfi', LONELY_ITEM: 'sfi' } },
      },
    })
    await renderAt('/correlates?view=related&outcome=HAPPY&country=22')
    const figure = await screen.findByRole('group', { name: /most strongly associated with it/ })
    expect(figureNote(figure)).toBe('')
    expect(screen.queryByText(/are left out/)).toBeNull()
  })

  test('Compare several starts from the pair and the first question’s top correlates', async () => {
    const calls = mockFetch(tier)
    const router = await renderAt('/correlates?view=matrix&a=HAPPY&b=sfi&country=22')
    await screen.findByRole('group', { name: /Correlations among 4 questions/ })
    expect(
      screen.getByText('Pick up to 10 questions to see how strongly each pair goes together.'),
    ).toBeVisible()
    const ranked = calls.find((url) => url.includes('/v1/correlates')) as string
    expect(ranked).toContain('outcome=HAPPY')
    const request = calls.find((url) => url.includes('/v1/correlations?')) as string
    expect(request).toContain('vars=HAPPY&vars=sfi&vars=LONELY&vars=ATTEND_SVCS&wave=Y1')
    expect(router.state.location.searchStr).not.toContain('vars=')
  })

  test('Compare several: a lower triangle by short names, no empty row or column, on a fixed scale', async () => {
    mockFetch(tier)
    const router = await renderAt('/correlates?view=matrix&vars=HAPPY,LONELY,ATTEND_SVCS')
    const figure = await screen.findByRole('group', { name: /Correlations among 3 questions/ })
    // The set builder: n of 10, a chip per question, "+ Add questions" last.
    const chips = screen.getByRole('list', { name: 'Questions in the table · 3 of 10' })
    expect(
      within(chips)
        .getAllByRole('button', { name: /^Remove / })
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Remove Happiness', 'Remove Loneliness', 'Remove Service attendance'])
    expect(within(chips).getByRole('button', { name: 'Add questions' })).toBeEnabled()
    expect(screen.queryByText(/Start from/)).toBeNull()
    const table = within(figure).getByRole('table')
    // Rows are the questions from the second on; columns up to the last
    // but one — by short name, with no numbers at six questions or fewer;
    // headings horizontal, over an empty, unshaded corner (review M7).
    expect(
      within(table)
        .getAllByRole('rowheader')
        .map((th) => th.textContent),
    ).toEqual(['Loneliness', 'Service attendance'])
    const headers = within(table).getAllByRole('columnheader')
    expect(headers.map((th) => th.textContent)).toEqual(['Happiness', 'Loneliness'])
    expect(table.textContent).not.toMatch(/Question ↓|with →/)
    const cells = within(table).getAllByRole('cell')
    expect(cells.map((cell) => cell.textContent)).toEqual([
      '−0.52',
      '',
      '·, built from the same answers',
      '+0.20*, few people',
    ])
    // The tint is on a fixed −1 to 1: −0.52 is the middle rust step, not the deepest.
    expect(cells[0]?.getAttribute('style')).toContain('var(--div-n3)')
    // One line of legend: the ramp's ends, the asterisk, the dot — no numbers of questions.
    const legend = figure.querySelector('[class*=legendRow]') as HTMLElement
    expect(legend.textContent).toBe(
      '−1+1* few people (Correlates’ own rule)· built from the same answers',
    )
    // The hover card: the row with the column, then the value (starred,
    // with the asterisk's words, when flagged).
    const lonely = within(table).getByRole('button', {
      name: 'Loneliness with Happiness, −0.52: see the two questions together',
    })
    fireEvent.focus(lonely)
    expect(tipLines(within(figure).getByRole('tooltip'))).toEqual([
      'Loneliness with Happiness',
      'Correlation: −0.52',
      'Based on 54 people who answered both',
    ])
    fireEvent.blur(lonely)
    const flagged = within(table).getByRole('button', { name: /\+0\.20, few people/ })
    fireEvent.focus(flagged)
    expect(tipLines(within(figure).getByRole('tooltip')).slice(1)).toEqual([
      'Correlation: +0.20*',
      'Based on 7 people who answered both',
      '* few people (Correlates’ own rule)',
    ])
    fireEvent.blur(flagged)
    expect(figureNote(figure)).toBe('')
    expect(screen.getByText('Select a cell to see the two questions together.')).toBeVisible()
    // A cell opens Compare two: the column first, the row second.
    fireEvent.click(lonely)
    await waitFor(() =>
      expect(router.state.location.searchStr).toBe(
        '?a=HAPPY&b=LONELY&vars=HAPPY%2CLONELY%2CATTEND_SVCS',
      ),
    )
  })

  test('on a phone Year and Where join Measured as in the Options sheet, the line naming all three (H8, ADR-0033)', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('40rem'),
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }))
    mockFetch(tier)
    const router = await renderAt('/correlates')
    await screen.findByRole('img', { name: /Life evaluation today and Feelings about household/ })
    // The answer first: no help line (the question sentence says it), and
    // Year and Where wait in the sheet; the line says all three.
    expect(screen.queryByText(/^Pick two questions to see/)).toBeNull()
    expect(screen.queryByRole('group', { name: 'Year' })).toBeNull()
    expect(screen.queryByLabelText('Where')).toBeNull()
    expect(screen.getByText('2023 · all countries, averaged · straight-line')).toBeVisible()
    // Swap is its arrows at the sentence's end, its word still its name.
    expect(screen.getByRole('button', { name: 'Swap' })).toHaveTextContent('⇄ Swap')
    const options = screen.getByRole('button', { name: 'Options' })
    fireEvent.click(options)
    const sheet = screen.getByRole('dialog', { name: 'Chart options' })
    expect(within(sheet).getByRole('group', { name: 'Year' })).toBeInTheDocument()
    expect(within(sheet).getByText(MIDYEAR_NOTE)).toBeInTheDocument()
    expect(within(sheet).getByRole('group', { name: 'Measured as' })).toBeInTheDocument()
    expect(
      within(sheet).getByRole('button', { name: 'What’s the difference?' }),
    ).toBeInTheDocument()
    fireEvent.change(within(sheet).getByLabelText('Where'), { target: { value: '22' } })
    await waitFor(() => expect(router.state.location.searchStr).toBe('?country=22'))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(options).toHaveFocus()
    expect(screen.getByText('2023 · United States · straight-line')).toBeVisible()
  })

  test('Compare several on a phone (or past six questions): numbered columns, the same numbers before the rows', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('40rem'),
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }))
    mockFetch(tier)
    await renderAt('/correlates?view=matrix&vars=HAPPY,LONELY,ATTEND_SVCS')
    const figure = await screen.findByRole('group', { name: /Correlations among 3 questions/ })
    const table = within(figure).getByRole('table')
    const headers = within(table).getAllByRole('columnheader')
    expect(headers.map((th) => th.textContent)).toEqual(['1', '2'])
    // A numbered heading's full name is its accessible name.
    expect(headers[0]).toHaveAttribute('aria-label', 'Happiness')
    // Every question has a row, so every number has its name.
    expect(
      within(table)
        .getAllByRole('rowheader')
        .map((th) => th.textContent),
    ).toEqual(['1. Happiness', '2. Loneliness', '3. Service attendance'])
  })

  test('a heading wraps to three lines at most: the column widens until it does', () => {
    const measure = (text: string) => text.length * 7
    expect(headingColumnWidth(['Happiness'], measure)).toBe(60)
    const long = ['Feelings about household income', 'Religious service attendance']
    const width = headingColumnWidth(long, measure)
    expect(width).toBeGreaterThan(60)
    for (const label of long)
      expect(
        wrapLabel(label, width - 2 * HEAT_CELL_PAD, measure, Infinity).length,
      ).toBeLessThanOrEqual(3)
    // Never past the cap: a longer heading takes more lines instead.
    expect(headingColumnWidth(['word '.repeat(60)], measure)).toBe(150)
  })

  test('Compare several: similar together is the server’s order; the page only reorders', async () => {
    mockFetch(tier)
    const router = await renderAt('/correlates?view=matrix&vars=HAPPY,LONELY,ATTEND_SVCS')
    const figure = await screen.findByRole('group', { name: /Correlations among 3 questions/ })
    expect(screen.getByLabelText('As added')).toBeChecked()
    fireEvent.click(screen.getByLabelText('Similar together'))
    await waitFor(() => expect(router.state.location.searchStr).toContain('order=similar'))
    const table = within(figure).getByRole('table')
    await waitFor(() =>
      expect(
        within(table)
          .getAllByRole('columnheader')
          .map((th) => th.textContent),
      ).toEqual(['Loneliness', 'Happiness']),
    )
    expect(
      within(table)
        .getAllByRole('rowheader')
        .map((th) => th.textContent),
    ).toEqual(['Happiness', 'Service attendance'])
    // The chips keep the order added.
    expect(
      within(screen.getByRole('list', { name: /Questions in the table/ }))
        .getAllByRole('button', { name: /^Remove / })
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Remove Happiness', 'Remove Loneliness', 'Remove Service attendance'])
  })

  test('Compare several: add with the multi-select picker, remove, reorder by keyboard and by drag', async () => {
    mockFetch(tier)
    const router = await renderAt('/correlates?view=matrix&vars=HAPPY,LONELY,ATTEND_SVCS')
    await screen.findByRole('group', { name: /Correlations among 3 questions/ })
    fireEvent.click(screen.getByRole('button', { name: 'Add questions' }))
    const dialog = screen.getByRole('dialog', { name: 'Add questions' })
    // Questions already in the table: ticked, disabled, said so.
    fireEvent.change(within(dialog).getByRole('searchbox'), { target: { value: 'happi' } })
    expect(within(dialog).getByRole('option', { name: 'Happiness, In the table' })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
    fireEvent.change(within(dialog).getByRole('searchbox'), { target: { value: 'secure' } })
    fireEvent.click(within(dialog).getByRole('option', { name: 'Secure Flourishing Index' }))
    expect(within(dialog).getByText('1 selected · room for 6 more')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add 1 to the table' }))
    await waitFor(() =>
      expect(router.state.location.searchStr).toContain('vars=HAPPY%2CLONELY%2CATTEND_SVCS%2Csfi'),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Remove Loneliness' }))
    await waitFor(() =>
      expect(router.state.location.searchStr).toContain('vars=HAPPY%2CATTEND_SVCS%2Csfi'),
    )
    // Alt+↑ moves a question earlier, and says where it went.
    const handle = screen.getByRole('button', { name: 'Move Service attendance' })
    handle.focus()
    fireEvent.keyDown(handle, { key: 'ArrowUp', altKey: true })
    await waitFor(() =>
      expect(router.state.location.searchStr).toContain('vars=ATTEND_SVCS%2CHAPPY%2Csfi'),
    )
    expect(screen.getByText('Service attendance moved to position 1 of 3.')).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Move Service attendance' })).toHaveFocus(),
    )
    // An arrow without Alt moves nothing.
    fireEvent.keyDown(screen.getByRole('button', { name: 'Move Happiness' }), { key: 'ArrowUp' })
    expect(router.state.location.searchStr).toContain('vars=ATTEND_SVCS%2CHAPPY%2Csfi')
    // Drag the last chip onto the first.
    const items = within(screen.getByRole('list', { name: /Questions in the table/ })).getAllByRole(
      'listitem',
    )
    const transfer = { setData: vi.fn(), effectAllowed: '' }
    fireEvent.dragStart(items[2] as HTMLElement, { dataTransfer: transfer })
    fireEvent.dragOver(items[0] as HTMLElement, { dataTransfer: transfer })
    fireEvent.drop(items[0] as HTMLElement, { dataTransfer: transfer })
    await waitFor(() =>
      expect(router.state.location.searchStr).toContain('vars=sfi%2CATTEND_SVCS%2CHAPPY'),
    )
    // At two, nothing more can go; at ten, nothing more can come.
    await renderAt('/correlates?view=matrix&vars=HAPPY,LONELY')
    const pairOnly = await screen.findByRole('list', { name: 'Questions in the table · 2 of 10' })
    const removers = within(pairOnly).getAllByRole('button', { name: /^Remove / })
    expect(removers.every((button) => (button as HTMLButtonElement).disabled)).toBe(true)
    const ten = ['HAPPY', 'LONELY', 'ATTEND_SVCS', 'sfi', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6']
    mockFetch({
      ...tier,
      '/data/variables.json': {
        variables: [
          sfiVariable,
          happyVariable,
          attendVariable,
          lonelyVariable,
          ...ten.slice(4).map((name) => ({ ...happyVariable, name, display_name: `Q ${name}` })),
        ],
      },
    })
    await renderAt(`/correlates?view=matrix&vars=${ten.join(',')}`)
    await screen.findByRole('list', { name: 'Questions in the table · 10 of 10' })
    const adds = screen.getAllByRole('button', { name: 'Add questions' })
    expect(adds[adds.length - 1]).toBeDisabled()
  })

  test('Compare several: a linked question not asked at the wave is left out, and named', async () => {
    mockFetch(tier)
    // LONELY is asked at Y1 only.
    await renderAt('/correlates?wave=Y2&view=matrix&vars=HAPPY,LONELY,ATTEND_SVCS')
    expect(await screen.findByText('Left out, not asked in 2024: Loneliness.')).toBeInTheDocument()
    expect(
      screen.getByRole('list', { name: 'Questions in the table · 2 of 10' }),
    ).toBeInTheDocument()
  })

  test('an old link asking for the adjusted model gets the usual notice, and never sends it', async () => {
    const calls = mockFetch(tier)
    await renderAt('/correlates?view=related&outcome=HAPPY&adjusted=true&country=22')
    expect(await screen.findByText(/This link asked for something/)).toHaveAttribute(
      'data-params',
      'adjusted',
    )
    const figure = await screen.findByRole('group', { name: /most strongly associated with it/ })
    expect(ruleLines(figure)).toBe(1) // the zero rule; no whiskers
    const correlates = calls.filter((url) => url.includes('/v1/correlates'))
    expect(correlates.length).toBeGreaterThan(0)
    expect(correlates.every((url) => !url.includes('adjusted'))).toBe(true)
  })

  test('one shared row: Year · Where, the wave’s reason under it all; Measured as in the chart’s toolbar', async () => {
    const calls = mockFetch(tier)
    const router = await renderAt('/correlates?a=HAPPY&b=LONELY')
    const figure = await screen.findByRole('img', { name: /Happiness and Loneliness in/ })
    const wave = screen.getByRole('group', { name: 'Year' })
    const where = screen.getByLabelText('Where')
    // How the chart is drawn lives in its header's toolbar (ADR-0029).
    const type = screen.getByRole('group', { name: 'Measured as' })
    expect(figure.closest('figure')?.querySelector('[data-toolbar]')).toContainElement(type)
    expect(within(type).getByLabelText('Straight-line')).toBeChecked()
    expect(screen.queryByRole('button', { name: /^Method/ })).toBeNull()
    // The reason a wave is unavailable is one line under the whole row,
    // not inside the Wave column; the disabled options point to it.
    // (Midyear is never unavailable: its questions come from any wave.)
    const note = screen.getByText(
      "2024 isn't available: the two questions weren't both asked in 2024.",
    )
    expect(wave).not.toContainElement(note)
    expect(note.previousElementSibling).toContainElement(where)
    expect(within(wave).getByLabelText('2024')).toHaveAccessibleDescription(note.textContent ?? '')
    expect(within(wave).getByLabelText('2023')).not.toHaveAccessibleDescription()
    // "What's the difference?" opens a note in plain words; Escape closes it.
    const info = screen.getByRole('button', { name: 'What’s the difference?' })
    expect(info).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(info)
    // Four short paragraphs, each method named in bold.
    const panel = document.getElementById(info.getAttribute('aria-controls') ?? '') as HTMLElement
    expect(panel).toBeVisible()
    expect(panel).toHaveAttribute('data-variant', 'info')
    const paragraphs = [...panel.querySelectorAll('p')].map((p) => p.textContent)
    expect(paragraphs).toHaveLength(4)
    expect(paragraphs[0]).toMatch(/^Both numbers run from −1 to 1\. Near 0/)
    expect(paragraphs[1]).toMatch(/^Straight-line \(Pearson\) treats answers as numbers/)
    expect(paragraphs[2]).toMatch(/^By rank \(Spearman\) puts people in order/)
    expect(paragraphs[3]).toMatch(/are pulling Straight-line\.$/)
    // Only the method names in their own paragraphs are bold; the last
    // sentence's "Straight-line" is plain (review L5).
    expect([...panel.querySelectorAll('strong')].map((b) => b.textContent)).toEqual([
      'Straight-line (Pearson)',
      'By rank (Spearman)',
    ])
    fireEvent.keyDown(info, { key: 'Escape' })
    expect(info).toHaveAttribute('aria-expanded', 'false')
    expect(info).toHaveFocus()
    // By rank: asked for and kept in the URL.
    fireEvent.click(within(type).getByLabelText('By rank'))
    await waitFor(() => expect(router.state.location.searchStr).toContain('method=spearman'))
    await waitFor(() => expect(calls.some((url) => url.includes('method=spearman'))).toBe(true))
    fireEvent.click(within(type).getByLabelText('Straight-line'))
    await waitFor(() => expect(router.state.location.searchStr).not.toContain('method='))
  })

  test('countries run A–Z by name in the select and across the matrix', async () => {
    mockFetch({
      ...tier,
      '/data/meta.json': {
        ...testMeta,
        countries: [...testMeta.countries, { code: 5, name: 'Albania', iso3: 'ALB' }],
      },
    })
    await renderAt('/correlates?view=related&outcome=HAPPY&scope=all&country=22')
    const matrix = await screen.findByRole('img', { name: /as a matrix/ })
    const select = within(screen.getByRole('main')).getByLabelText('Where') as HTMLSelectElement
    // The average, each side by side, then every country A–Z (a list to
    // pick from, not a sort).
    expect([...select.options].map((option) => option.text)).toEqual([
      'All countries, averaged',
      'Each country side by side',
      'Albania',
      'Testland',
      'United States',
    ])
    expect(select.value).toBe('each')
    expect(
      within(matrix)
        .getAllByRole('columnheader')
        .slice(1)
        .map((th) => th.textContent),
    ).toEqual(['United States', 'Albania', 'Testland'])
  })

  test('the model cards are retired: an old link lands on the not-found page', async () => {
    mockFetch(tier)
    await renderAt('/model-cards#continuous')
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
    expect(screen.queryByText(/Model card/)).toBeNull()
  })

  test('a question with no order says so instead of asking the API', async () => {
    const calls = mockFetch(tier)
    await renderAt('/correlates?view=related&outcome=URBAN_RURAL')
    expect(await screen.findByText(/a set of categories with no order/)).toBeInTheDocument()
    expect(calls.some((url) => url.includes('/v1/correlates'))).toBe(false)
  })

  test('a wave the questions were not asked in is unavailable, and the line under the row says why — never Midyear', async () => {
    mockFetch(tier)
    // Compare two: the pair's waves; Midyear stays open (ADR-0020).
    await renderAt('/correlates?a=HAPPY&b=LONELY')
    await screen.findByRole('img', { name: /Happiness and Loneliness in/ })
    const wave = screen.getByRole('group', { name: 'Year' })
    expect(within(wave).getByLabelText('Midyear')).toBeEnabled()
    expect(within(wave).getByLabelText('2024')).toBeDisabled()
    expect(within(wave).getByLabelText('2024')).toHaveAccessibleDescription(
      "2024 isn't available: the two questions weren't both asked in 2024.",
    )
    // A link at Midyear with no midyear question in view shows the other
    // answers' wave instead, and says so.
    const router = await renderAt('/correlates?view=related&outcome=HAPPY&wave=MY')
    await waitFor(() => expect(router.state.location.searchStr).not.toContain('wave='))
    expect(
      await screen.findByText('No midyear question is left, so the page switched to 2023.'),
    ).toBeInTheDocument()
  })

  test('the shared row after the sentence: Year, then Where (ADR-0029)', async () => {
    mockFetch(tier)
    await renderAt('/correlates?country=22')
    await screen.findByRole('img', { name: /Life evaluation today and Feelings about household/ })
    expect(barLabels().slice(0, 2)).toEqual(['Year', 'Where'])
  })

  test('Where writes the URLs the Country select and the scope toggle wrote (ADR-0029)', async () => {
    const calls = mockFetch({
      ...tier,
      'filter=country_code%3A1': {
        ...rankedPlain,
        meta: { ...rankedPlain.meta, filters: { country_code: [1] } },
      },
    })
    const router = await renderAt('/correlates?view=related&outcome=HAPPY&country=22')
    await screen.findByRole('group', { name: /most strongly associated with it/ })
    const where = screen.getByLabelText('Where')
    // A country: `country`, the one-country scope.
    fireEvent.change(where, { target: { value: '1' } })
    await waitFor(() =>
      expect(calls.some((url) => url.includes('filter=country_code%3A1'))).toBe(true),
    )
    expect(router.state.location.searchStr).toBe('?view=related&outcome=HAPPY&country=1')
    // Each country side by side: `scope=all`, the country kept.
    fireEvent.change(where, { target: { value: 'each' } })
    await waitFor(() =>
      expect(router.state.location.searchStr).toBe(
        '?view=related&outcome=HAPPY&scope=all&country=1',
      ),
    )
    // The average: neither (the default), and back to one country.
    fireEvent.change(where, { target: { value: 'all' } })
    await waitFor(() => expect(router.state.location.searchStr).toBe('?view=related&outcome=HAPPY'))
    fireEvent.change(where, { target: { value: '22' } })
    await waitFor(() =>
      expect(router.state.location.searchStr).toBe('?view=related&outcome=HAPPY&country=22'),
    )
  })
})

describe('correlates helpers', () => {
  test('the diverging tint is quantized onto the eleven ramp tokens, never a resolved color', () => {
    expect(divergingTint(null)).toBe('transparent')
    expect(divergingTint(-1)).toBe(DIVERGING_RAMP[0])
    expect(divergingTint(0)).toBe(DIVERGING_RAMP[5])
    expect(divergingTint(1)).toBe(DIVERGING_RAMP[10])
    expect(divergingTint(0.4)).toBe('var(--div-p2)')
    expect(divergingTint(-2)).toBe('var(--div-n5)') // clamped
    expect(divergingTint(1.5, 3)).toBe('var(--div-p3)') // scaled to the extent
    expect(DIVERGING_RAMP).toHaveLength(11)
    expect(signMark(-0.1)).toBe('var(--div-neg-mark)')
    expect(signMark(0.1)).toBe('var(--div-pos-mark)')
    expect(signMark(null)).toBe('var(--div-pos-mark)')
    // A value that shows as 0.00 has no sign on the page: neutral ink.
    expect(signMark(0.004)).toBe('var(--ink-secondary)')
    expect(signMark(-0.004)).toBe('var(--ink-secondary)')
    expect(signMark(0)).toBe('var(--ink-secondary)')
    expect(signMark(-0.005)).toBe('var(--div-neg-mark)')
    expect(formatEstimate(-0.004, 'pearson_r')).toBe('0.00')
  })

  test('predictor order, the cell lookup, countries by name', () => {
    expect(predictorOrder(acrossPlain.rows)).toEqual(['LONELY', 'ATTEND_SVCS'])
    expect(heatCells(acrossPlain.rows).get('LONELY:22')?.estimate).toBe(-0.4)
    expect(
      countriesByName([
        { code: 22, name: 'United States', iso3: 'USA' },
        { code: 30, name: 'China', iso3: 'CHN' },
        { code: 2, name: 'Sweden', iso3: 'SWE' },
      ]).map((country) => country.name),
    ).toEqual(['China', 'Sweden', 'United States'])
  })

  test('the legend and subtitle say the window in words', () => {
    expect(legendEnds(0.52, 'pearson_r')).toEqual(['−0.52', '+0.52'])
    expect(acrossSubtitle(20, 'Japan', 'Y2')).toBe(
      'correlation, −1 to 1 · 2024 · the 20 questions ranked for Japan, country by country',
    )
    expect(acrossSubtitle(1, 'Japan', 'Y1')).toContain('the 1 question ranked for Japan')
    const countries = [
      { code: 22, name: 'United States', iso3: 'USA' },
      { code: 30, name: 'China', iso3: 'CHN' },
      { code: 2, name: 'Sweden', iso3: 'SWE' },
    ]
    expect(pinnedFirst(countries, 2).map((country) => country.name)).toEqual([
      'Sweden',
      'China',
      'United States',
    ])
    expect(pinnedFirst(countries, undefined).map((country) => country.name)).toEqual([
      'China',
      'Sweden',
      'United States',
    ])
    // A short name only when the catalog serves one; the display name otherwise.
    expect(shortName(happyVariable)).toBe('Happiness')
    expect(shortName({ ...happyVariable, short_label: 'SFI' })).toBe('SFI')
    expect(shortName({ ...happyVariable, short_label: ' ' })).toBe('Happiness')
  })

  test('the ranking floor: cells below it are known', () => {
    expect(belowFloor({ n: 7 }, 100)).toBe(true)
    expect(belowFloor({ n: 100 }, 100)).toBe(false)
    expect(belowFloor({ n: 7 }, null)).toBe(false)
    // An asterisk only on a value: a cell with no estimate says so instead.
    expect(fewPeople({ estimate: 0.1, n: 7, flagged: false }, 100)).toBe(true)
    expect(fewPeople({ estimate: null, n: 7, flagged: false }, 100)).toBe(false)
    expect(fewPeople({ estimate: 0.1, n: 700, flagged: false }, 100)).toBe(false)
    // An average: starred when the server flags every country in it
    // below the floor, whatever the countries' total (ADR-0020).
    expect(fewPeople({ estimate: 0.1, n: 700, flagged: true }, 100)).toBe(true)
    // Columns past the visible edge of the matrix, for the "N more" hint.
    expect(columnsPastEdge([100, 200, 300, 400], 250)).toBe(2)
    expect(columnsPastEdge([100, 200], 250)).toBe(0)
  })

  test('plain words for the method and the waves', () => {
    expect(statisticPhrase(undefined)).toBe('correlation, −1 to 1')
    expect(statisticPhrase('spearman')).toBe('correlation by rank, −1 to 1')
    expect(rankedSubtitle('Japan', undefined, 'Y2')).toBe('correlation, −1 to 1 · 2024 · Japan')
    expect(axisEnds('Happiness', 'Life satisfaction')).toEqual([
      '← higher answers to Life satisfaction go with lower answers to Happiness',
      'higher answers to Life satisfaction go with higher answers to Happiness →',
    ])
    // No tooltip carries an n (ADR-0016, restored by ADR-0019); a
    // correlation few people are behind keeps its asterisk, and no more.
    expect(rankedTip({ estimate: 0.412, stat: 'pearson_r' }, 'Gratitude')).toBe(
      'Gratitude\nCorrelation: +0.41',
    )
    expect(rankedTip({ estimate: 0.412, stat: 'pearson_r' }, 'Gratitude', true)).toBe(
      'Gratitude\nCorrelation: +0.41*\n* few people (Correlates’ own rule)',
    )
    expect(starred('+0.41', true)).toBe('+0.41*')
    expect(starred('+0.41', false)).toBe('+0.41')
    // Why a wave is unavailable, from the waves the measure was asked in.
    expect(waveNote(['Y1', 'Y2'])).toBe(
      "Midyear isn't available: this question wasn't asked in the midyear survey.",
    )
    expect(waveNote(['Y1', 'MY'])).toBe("2024 isn't available: this question wasn't asked in 2024.")
    expect(waveNote(['MY'])).toBe(
      "2023 and 2024 aren't available: this question was asked only in the midyear survey.",
    )
    expect(waveNote(['Y1'])).toBe(
      "Midyear and 2024 aren't available: this question was asked only in 2023.",
    )
    expect(waveNote(['Y1', 'MY', 'Y2'])).toBeUndefined()
    expect(waveNote([])).toBeUndefined()
    // For a pair, and for a table (a wave opens with two questions asked).
    expect(waveNote(['Y1', 'Y2'], 'pair')).toBe(
      "Midyear isn't available: the two questions weren't both asked in the midyear survey.",
    )
    expect(waveNote(['Y1'], 'table')).toBe(
      "Midyear and 2024 aren't available: fewer than two of these questions were asked in the midyear survey and 2024.",
    )
  })

  test('Compare two in words: axis titles, tooltips without n, fixed tint bins', () => {
    const todayDetail: VariableDetail = {
      ...happyDetail,
      value_labels: [
        { code: 0, label: 'Worst possible', wave: null, country_code: null, is_nonresponse: false },
        { code: 5, label: '', wave: null, country_code: null, is_nonresponse: false },
        { code: 10, label: 'Best possible', wave: null, country_code: null, is_nonresponse: false },
        { code: 99, label: '(Refused)', wave: null, country_code: null, is_nonresponse: true },
      ],
    }
    // A numbered axis names its ends; an axis of words needs none.
    expect(pairAxisTitle(todayVariable, todayDetail)).toBe(
      'Life evaluation today · 0 = Worst possible, 10 = Best possible',
    )
    const feelingsDetail: VariableDetail = {
      ...happyDetail,
      ...incomeVariable,
      value_labels: FEELINGS.map((row) => ({
        code: row.code,
        label: row.label,
        wave: null,
        country_code: null,
        is_nonresponse: false,
      })),
    }
    expect(pairAxisTitle(incomeVariable, feelingsDetail)).toBe('Feelings about household income')
    expect(pairAxisTitle(sfiVariable, todayDetail)).toBe('Secure Flourishing Index')
    // Cards in plain words (review M2, ADR-0022): the column, the share
    // and the row's answer, the CI, and how many gave both — no asterisk.
    expect(shareCI(0.438, 0.864, 0.95)).toBe('95% CI: [44%, 86%]')
    expect(shareCI(-0.004, 0.021, 0.9)).toBe('90% CI: [0%, 2%]')
    expect(shareCI(null, 0.5, 0.95)).toBeUndefined()
    const tip = {
      aLevel: '0',
      aShort: 'Life evaluation today',
      bLevel: 'Finding it very difficult on present income',
      bShort: 'Feelings about household income',
      share: 0.65,
      ci: shareCI(0.438, 0.864, 0.95),
      n: 41,
    }
    // A worded answer stands on its own after the share.
    expect(pairCellTip(tip)).toBe(
      'Life evaluation today: 0\n65% — Finding it very difficult on present income\n95% CI: [44%, 86%]\n41 people in the sample gave both answers',
    )
    expect(pairCellTip({ ...tip, share: 0.004, ci: undefined, n: 1 })).toBe(
      'Life evaluation today: 0\n<1% — Finding it very difficult on present income\n1 person in the sample gave both answers',
    )
    expect(pairCellTip({ ...tip, share: null })).toBe(
      'Life evaluation today: 0\nNobody here gave this answer.',
    )
    // A bare number needs its question (the owner's check, 30 Sept: "20% —
    // 10" said nothing): the first line, the CI and the count as before.
    const numbered = {
      aLevel: 'More than once a week',
      aShort: 'Religious service attendance',
      bLevel: '10',
      bShort: 'Life evaluation today',
      share: 0.2,
      ci: shareCI(0.171, 0.229, 0.95),
      n: 1204,
    }
    expect(pairCellTip(numbered)).toBe(
      'Religious service attendance: More than once a week\n20% answered 10 on Life evaluation today\n95% CI: [17%, 23%]\n1,204 people in the sample gave both answers',
    )
    expect(pairCellTip({ ...numbered, share: null })).toBe(
      'Religious service attendance: More than once a week\nNobody here gave this answer.',
    )
    expect(pairCellTip(numbered)).not.toMatch(/likely range/i)
    // Only a bare number: a range of a binned scale, or an answer that
    // starts with a number, keeps the dash.
    for (const bLevel of ['2.5–3.2', '10 or more', '1 to 2 hours']) {
      expect(pairCellTip({ ...numbered, bLevel, ci: undefined }).split('\n')[1]).toBe(
        `20% — ${bLevel}`,
      )
    }
    expect(
      pairBarTip({
        level: '8',
        short: 'Life evaluation today',
        share: 0.25,
        ci: shareCI(0.2474, 0.2561, 0.95),
        n: 3001,
      }),
    ).toBe(
      'Life evaluation today: 8\n25% of people\n95% CI: [25%, 26%]\n3,001 people in the sample gave this answer',
    )
    // Shares: whole percents, "<1%" for a sliver, never "0%" above zero.
    expect(shareLabel(0.57)).toBe('57%')
    expect(shareLabel(0.004)).toBe('<1%')
    expect(shareLabel(0)).toBe('0%')
    // A narrow column leaves the "%" to the key.
    expect(shareLabel(0.57, false)).toBe('57')
    expect(shareLabel(0.004, false)).toBe('<1')
    // Fixed bins at 0/5/10/20/30/45/60/75/90%, onto the grid's nine ramp
    // tokens: they reach the top.
    expect([0, 0.049, 0.05, 0.1, 0.2, 0.3, 0.45, 0.6, 0.75, 0.9, 1].map(shareTint)).toEqual([
      SHARE_RAMP[0],
      SHARE_RAMP[0],
      SHARE_RAMP[1],
      SHARE_RAMP[2],
      SHARE_RAMP[3],
      SHARE_RAMP[4],
      SHARE_RAMP[5],
      SHARE_RAMP[6],
      SHARE_RAMP[7],
      SHARE_RAMP[8],
      SHARE_RAMP[8],
    ])
    // "Yes" at 84% and at 93% (review H3): two different steps.
    expect(shareTint(0.84)).not.toBe(shareTint(0.93))
    expect([shareTint(0.84), shareTint(0.93)]).toEqual(['var(--seq-800)', 'var(--seq-900)'])
    // Nine steps for the grid alone: the sequential ramp's seven — the
    // map's and the What Matters matrix's, shade for shade — then two
    // deeper ones.
    expect(SHARE_RAMP).toHaveLength(9)
    expect(SEQUENTIAL_RAMP).toHaveLength(7)
    expect(SHARE_RAMP.slice(0, 7)).toEqual([...SEQUENTIAL_RAMP])
    expect(SHARE_RAMP.slice(7)).toEqual(['var(--seq-800)', 'var(--seq-900)'])
    expect(shareTint(null)).toBe('transparent')
  })

  test('the pair CSV: every cell with both answers in words, its column’s share and n', () => {
    const lines = pairToCsv(pairFixture).trim().split('\n')
    expect(lines).toContain('# x: ATTEND_SVCS')
    expect(lines).toContain('# y: INCOME_FEELINGS')
    expect(lines).toContain('# correlation: 0.31 (pearson_r, n=60)')
    expect(lines).toContain('# cell_flag_below: 5')
    expect(lines).toContain('# column_flag_below: 10')
    const header = lines.find((line) => !line.startsWith('#')) as string
    expect(header.split(',').slice(0, 6)).toEqual([
      'x',
      'x_label',
      'x_share',
      'x_n',
      'y',
      'y_label',
    ])
    expect(header.endsWith(',cell_flagged')).toBe(true)
    const rows = lines.slice(lines.indexOf(header) + 1)
    expect(rows).toHaveLength(12)
    expect(rows[0]).toMatch(
      /^3,Never,0\.3,18,4,Finding it very difficult on present income,proportion,0\.5,/,
    )
    expect(rows[3]?.endsWith(',True')).toBe(true)
    expect(rows[0]?.endsWith(',False')).toBe(true)
  })

  test('point estimates say so in their cards; signed formatting', () => {
    const plain = plainRow('LONELY', -0.52)
    // A plain correlation's card: no CI line (none is computed), its n in
    // words, never the weight's column.
    expect(tipText(plain, 'Loneliness')).toBe(
      `Loneliness\nCorrelation: −0.52\nBased on ${plain.n} people who answered both`,
    )
    expect(tipText(plain, 'Loneliness')).not.toContain('n =')
    expect(tipText(plain, 'Loneliness')).not.toContain('w_c1')
    expect(formatEstimate(-0.52, 'pearson_r')).toBe('−0.52')
    expect(formatEstimate(0.3, 'beta')).toBe('+0.30')
    expect(formatEstimate(0, 'spearman_r')).toBe('0.00')
  })

  test('HeatTable column labels are sort buttons only when asked; the corner never is', () => {
    const rows = [{ key: 'a', label: 'Alpha' }]
    const columns = FOUR_COLUMNS.slice(0, 2)
    const cellAt = () => ({ text: '1.00', title: 'tip', tint: 'var(--seq-100)' })
    const { unmount } = render(
      <HeatTable caption="c" corner="Rows" rows={rows} columns={columns} cellAt={cellAt} />,
    )
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    unmount()
    const onSort = vi.fn()
    render(
      <HeatTable
        caption="c"
        corner="Rows"
        rows={rows}
        columns={columns}
        cellAt={cellAt}
        sort={{ column: 'x', dir: 'desc' }}
        onSort={onSort}
      />,
    )
    // Rows are ordered by value, never by name (ADR-0029): the corner is
    // a plain label.
    const corner = screen.getByRole('columnheader', { name: 'Rows' })
    expect(corner).not.toHaveAttribute('aria-sort')
    expect(within(corner).queryByRole('button')).toBeNull()
    expect(screen.getByRole('columnheader', { name: /X/ })).toHaveAttribute(
      'aria-sort',
      'descending',
    )
    fireEvent.click(screen.getByRole('button', { name: 'W' }))
    expect(onSort.mock.calls).toEqual([['w']])
  })

  test('HeatTable renders an em dash for a missing cell and the hidden n for a present one', () => {
    render(
      <HeatTable
        caption="cap"
        corner="rows ↓ · cols →"
        rows={[{ key: 'a', label: 'A' }]}
        columns={[
          { key: 'x', label: 'X' },
          { key: 'y', label: 'Y' },
        ]}
        cellAt={(_row, column) =>
          column.key === 'x'
            ? { text: '+0.10', title: 'tip', tint: 'var(--div-500)', hidden: ', too few to rank' }
            : undefined
        }
      />,
    )
    const cells = screen.getAllByRole('cell')
    expect(cells.map((cell) => cell.textContent)).toEqual(['+0.10, too few to rank', '—'])
    expect(cells[0]?.getAttribute('style')).toContain('var(--div-500)')
    // Without a column width, columns keep fitting their one-line labels.
    expect(screen.getByRole('table')).not.toHaveAttribute('data-fixed')
    const row: EstimateRow = plainRow('LONELY', 0.2)
    expect(row.ci_method).toBe('none')
  })

  test('a midyear question wears its small tag: a heat table’s headers, a ranked row', () => {
    render(
      <HeatTable
        caption="cap"
        corner="rows ↓ · cols →"
        rows={[{ key: 'a', label: 'Daily social media time', tag: 'Midyear' }]}
        columns={[{ key: 'x', label: 'Loneliness' }]}
        cellAt={() => ({ text: '+0.10', title: 'tip', tint: 'var(--div-p1)' })}
      />,
    )
    const header = screen.getByRole('rowheader')
    expect(header.textContent).toBe('Daily social media timeMidyear')
    expect(within(header).getByText('Midyear').tagName).toBe('SPAN')
    cleanup()
    const figure = render(
      <RankedBar
        rows={[plainRow('TIME_MEDIA', 0.3), plainRow('LONELY', -0.2)]}
        meta={testMeta}
        responseMeta={testResponseMeta({ stat: 'pearson_r' })}
        variable={happyVariable}
        color="var(--div-pos-mark)"
        labelOf={(row) =>
          row.predictor === 'TIME_MEDIA' ? 'Daily social media time' : 'Loneliness'
        }
        fixedScale={CORRELATION_SCALE}
        fitLabels
        tagOf={(row) => (row.predictor === 'TIME_MEDIA' ? 'Midyear' : undefined)}
      />,
    ).container
    const tags = [...figure.querySelectorAll('tspan[font-size="11"]')].map(
      (node) => node.textContent,
    )
    expect(tags).toEqual(['Midyear'])
    expect(figure.querySelector('svg')?.textContent).toContain('Daily social media time Midyear')
  })

  test('HeatTable: past the edge, "N more →" is a button that pages the box beside its sticky column', () => {
    const layout = fakeHeatLayout(250)
    try {
      render(
        <HeatTable
          caption="cap"
          corner="rows ↓ · cols →"
          rows={[{ key: 'a', label: 'A' }]}
          columns={FOUR_COLUMNS}
          cellAt={() => ({ text: '1.00', title: 'tip', tint: 'var(--seq-100)' })}
          columnWidth={96}
        />,
      )
      // X is cut at the box's edge (250); Y and Z lie past it.
      const more = screen.getByRole('button', { name: '3 more →' })
      fireEvent.click(more)
      // X, the first column not wholly in view, comes in beside the
      // sticky first column (which ends at 100): 100, not the box's 150.
      expect(layout.scrollBy).toHaveBeenCalledWith({ left: 100 })
      const table = screen.getByRole('table')
      expect(table).toHaveAttribute('data-fixed')
      expect(table.getAttribute('style')).toContain('--heat-column: 96px')
    } finally {
      layout.restore()
    }
  })

  test('HeatTable: the sorted column wears its arrow and aria-sort, and comes into view', () => {
    const layout = fakeHeatLayout(250)
    try {
      const table = (sort: { column: string; dir: 'asc' | 'desc' }) => (
        <HeatTable
          caption="cap"
          corner="rows ↓ · cols →"
          rows={[{ key: 'a', label: 'A' }]}
          columns={FOUR_COLUMNS}
          cellAt={() => undefined}
          columnWidth={96}
          sort={sort}
        />
      )
      const { rerender } = render(table({ column: 'z', dir: 'desc' }))
      const z = screen.getByRole('columnheader', { name: /^Z/ })
      expect(z.textContent).toBe('Z\u00a0▼')
      expect(z).toHaveAttribute('aria-sort', 'descending')
      expect(screen.getByRole('columnheader', { name: 'W' })).not.toHaveAttribute('aria-sort')
      // Z spans 400–500 past the box's edge (250): it comes in beside the
      // sticky column, which ends at 100.
      expect(layout.scrollBy).toHaveBeenLastCalledWith({ left: 300 })
      layout.scrollBy.mockClear()
      // A sort on a column already in view leaves the box be.
      rerender(table({ column: 'w', dir: 'asc' }))
      expect(screen.getByRole('columnheader', { name: /^W/ }).textContent).toBe('W\u00a0▲')
      expect(layout.scrollBy).not.toHaveBeenCalled()
    } finally {
      layout.restore()
    }
  })
})
