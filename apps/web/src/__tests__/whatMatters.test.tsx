// What Matters (Phase 5): the midyear family from the catalog — the
// ranking set as one countries × items matrix, the rest chartable — the
// split within one country, one view on screen at a time, and no jargon.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryHistory } from '@tanstack/react-router'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { resetNegativePathCache } from '../api/staticFirst'
import type { ApiHealth, VariableDetail, VariableSummary } from '../api/types'
import { SEQUENTIAL_RAMP } from '../charts/theme'
import { tintInk } from '../charts/HeatTable'
import { createAppRouter } from '../router'
import { happyVariable, sfiVariable, testMeta, testResponse, testRow } from '../test-utils/fixtures'
import { barLabels } from '../test-utils/bar'
import { IMPORTANCE_ITEMS, splitMidyear } from '../topics'
import {
  defaultSplitCountry,
  importanceLine,
  itemLabel,
  matrixCountryOrder,
  matrixSteps,
  narrowestWrap,
  orderMatrixRows,
  rankingRows,
  sortSplitGroups,
  splitGroupOrder,
} from '../views/whatMattersRows'

const okHealth: ApiHealth = {
  status: 'ok',
  service: 'flourish-atlas-api',
  version: '0.2.0',
  git_sha: 'abc1234def',
  data: 'ok',
  data_version: 'test.1.0.0',
}

const JARGON = /retention|attrition|longitudinal|cohort|wave pair|coverage/i

const midyear = (
  name: string,
  display: string,
  extra: Partial<VariableSummary> = {},
): VariableSummary => ({
  ...happyVariable,
  name,
  display_name: display,
  wording: `How important is ${display.toLowerCase()}?`,
  family: 'midyear',
  waves_available: ['MY'],
  ...extra,
})

const money = midyear('MONEY', 'Importance: money')
const relation = midyear('GOOD_RELATION', 'Importance: good relationships')
const timeMedia = midyear('TIME_MEDIA', 'Daily social media time', {
  scale_type: 'ordinal',
  direction: 'none',
  polarity: 'ascending',
  min: 1,
  max: 3,
  default_stat: 'proportion',
})
const foodInsecure = midyear('FOOD_INSECURE', 'Household ran out of food', {
  scale_type: 'ordinal',
  min: 1,
  max: 3,
  default_stat: 'proportion',
})
const mentalHealth: VariableSummary = {
  ...happyVariable,
  name: 'MENTAL_HEALTH',
  display_name: 'Mental health',
}
const financial: VariableSummary = {
  ...sfiVariable,
  name: 'sfi_financial',
  display_name: 'SFI: financial & material stability',
}

const byCountry = (outcome: string, offset: number) =>
  testResponse(
    [
      testRow({ group: { country_code: 1 }, estimate: 6 + offset, weight: 'w_l1m' }),
      testRow({ group: { country_code: 22 }, estimate: 7 + offset, weight: 'w_l1m' }),
    ],
    { outcome, waves: ['MY'], weight_key: 'my', weight: 'w_l1m' },
  )

const byAge = (outcome: string) =>
  testResponse(
    [1, 22].flatMap((code) =>
      ['18-24', '25-29'].map((band, index) =>
        testRow({
          group: { country_code: code, age_band: band },
          estimate: 5 + index + code / 100,
        }),
      ),
    ),
    { outcome, waves: ['MY'], by: ['country_code', 'age_band'] },
  )

// By gender: the United States has a group with a row but no estimate
// (kept — ADR-0011); Testland has no Female rows at all (omitted), and
// its row with no gender is no group.
const byGender = (outcome: string) =>
  testResponse(
    [
      testRow({ group: { country_code: 22, gender: 1 }, estimate: 7 }),
      testRow({
        group: { country_code: 22, gender: 2 },
        estimate: null,
        ci_lo: null,
        ci_hi: null,
        n: 3,
      }),
      testRow({ group: { country_code: 1, gender: 1 }, estimate: 6 }),
      testRow({ group: { country_code: 1, gender: null }, estimate: null, n: 0 }),
    ],
    { outcome, waves: ['MY'], by: ['country_code', 'gender'] },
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
  '/data/variables.json': {
    variables: [
      sfiVariable,
      happyVariable,
      money,
      relation,
      timeMedia,
      foodInsecure,
      mentalHealth,
      financial,
    ],
  },
  '/data/v1/MONEY/MY/mean_by-country_code.json': byCountry('MONEY', 0),
  '/data/v1/GOOD_RELATION/MY/mean_by-country_code.json': byCountry('GOOD_RELATION', 1),
  '/data/v1/MONEY/MY/mean_by-country_code-age_band.json': byAge('MONEY'),
  '/data/v1/GOOD_RELATION/MY/mean_by-country_code-age_band.json': byAge('GOOD_RELATION'),
  '/data/v1/MONEY/MY/mean_by-country_code-gender.json': byGender('MONEY'),
  '/data/v1/GOOD_RELATION/MY/mean_by-country_code-gender.json': byGender('GOOD_RELATION'),
  '/data/v1/TIME_MEDIA/variable.json': {
    ...timeMedia,
    value_labels: [
      { code: 1, label: 'None', wave: null, country_code: null, is_nonresponse: false },
      { code: 2, label: 'Up to an hour', wave: null, country_code: null, is_nonresponse: false },
      {
        code: 3,
        label: 'More than an hour',
        wave: null,
        country_code: null,
        is_nonresponse: false,
      },
    ],
    missingness: [],
    scoring: null,
    components: [],
  },
  '/data/v1/TIME_MEDIA/MY/proportion_by-country_code.json': testResponse(
    [1, 22].flatMap((code) =>
      [1, 2, 3].map((level) =>
        testRow({
          group: { country_code: code },
          stat: 'proportion',
          level,
          estimate: level / 6 + (code === 22 ? 0.05 : 0),
        }),
      ),
    ),
    { outcome: 'TIME_MEDIA', stat: 'proportion', waves: ['MY'] },
  ),
  '/health': okHealth,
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

function visibleText(element: HTMLElement): string {
  const clone = element.cloneNode(true) as HTMLElement
  for (const node of clone.querySelectorAll('style, script')) node.remove()
  return clone.textContent ?? ''
}

describe('the midyear family from the catalog', () => {
  test('splits into the ranking set (catalog order) and the chartable rest (A–Z)', () => {
    const { ranking, chartable } = splitMidyear([
      relation,
      timeMedia,
      money,
      foodInsecure,
      happyVariable,
    ])
    expect(ranking.map((item) => item.name)).toEqual(['GOOD_RELATION', 'MONEY'])
    expect(chartable.map((item) => item.name)).toEqual(['TIME_MEDIA', 'FOOD_INSECURE'])
    expect(IMPORTANCE_ITEMS).toHaveLength(7)
    expect(splitMidyear([]).ranking).toEqual([])
  })

  test('the matrix orders countries by one item, nulls last, ties by name — never A–Z', () => {
    const rows = rankingRows(
      [byCountry('MONEY', 0), byCountry('GOOD_RELATION', 1)],
      [money, relation],
    )
    expect(matrixCountryOrder(rows, testMeta, 'MONEY', 'desc')).toEqual([22, 1])
    expect(matrixCountryOrder(rows, testMeta, 'MONEY', 'asc')).toEqual([1, 22])
    const withNull = rows.map((row) =>
      row.group['country_code'] === 22 && row.group['outcome'] === 'MONEY'
        ? { ...row, estimate: null }
        : row,
    )
    expect(matrixCountryOrder(withNull, testMeta, 'MONEY', 'desc')).toEqual([1, 22])
    // A tie (or an item no row has) reads in name order, a tie-break.
    const tied = rows.map((row) => ({ ...row, estimate: 7 }))
    expect(matrixCountryOrder(tied, testMeta, 'MONEY', 'desc')).toEqual([1, 22])
    expect(matrixCountryOrder(rows, testMeta, 'NOT_AN_ITEM', 'desc')).toEqual([1, 22])
    expect(
      orderMatrixRows(rows, [22, 1], [money, relation]).map((row) => [
        row.group['country_code'],
        row.group['outcome'],
      ]),
    ).toEqual([
      [22, 'MONEY'],
      [22, 'GOOD_RELATION'],
      [1, 'MONEY'],
      [1, 'GOOD_RELATION'],
    ])
  })

  test('the split’s groups sorted: by an item, or their own order either way', () => {
    const rows = [
      testRow({ group: { outcome: 'MONEY', gender: 1 }, estimate: 6 }),
      testRow({ group: { outcome: 'MONEY', gender: 2 }, estimate: 8 }),
      testRow({ group: { outcome: 'MONEY', gender: 3 }, estimate: null }),
      testRow({ group: { outcome: 'GOOD_RELATION', gender: 1 }, estimate: 9 }),
    ]
    const groups = [1, 2, 3]
    expect(sortSplitGroups(groups, rows, 'gender', 'MONEY', 'desc')).toEqual([2, 1, 3])
    expect(sortSplitGroups(groups, rows, 'gender', 'MONEY', 'asc')).toEqual([1, 2, 3])
    expect(sortSplitGroups(groups, rows, 'gender', undefined, 'asc')).toEqual([1, 2, 3])
    expect(sortSplitGroups(groups, rows, 'gender', undefined, 'desc')).toEqual([3, 2, 1])
    expect(groups).toEqual([1, 2, 3])
  })

  test('within a country: its groups in the served order, only those with rows; the US by default', () => {
    const rows = [
      testRow({ group: { outcome: 'MONEY', gender: 2 }, estimate: null }),
      testRow({ group: { outcome: 'MONEY', gender: null }, estimate: null }),
      testRow({ group: { outcome: 'GOOD_RELATION', gender: 2 }, estimate: 7 }),
    ]
    // Female has rows (one with no estimate): a group. No Male rows: no
    // group. A row with no gender is none.
    expect(splitGroupOrder(rows, 'gender', testMeta)).toEqual([2])
    expect(
      splitGroupOrder(
        [...rows, testRow({ group: { outcome: 'MONEY', gender: 1 } })],
        'gender',
        testMeta,
      ),
    ).toEqual([1, 2])
    expect(splitGroupOrder(rows, 'no_such_column', testMeta)).toEqual([])
    // The data table follows the matrix: group, then item; the rest last.
    expect(
      orderMatrixRows(rows, [2], [money, relation], 'gender').map((row) => [
        row.group['gender'],
        row.group['outcome'],
      ]),
    ).toEqual([
      [2, 'MONEY'],
      [2, 'GOOD_RELATION'],
      [null, 'MONEY'],
    ])
    expect(defaultSplitCountry(testMeta)).toBe(22)
    expect(
      defaultSplitCountry({
        countries: [
          { code: 3, name: 'Zedland', iso3: 'ZED' },
          { code: 5, name: 'Alphaland', iso3: 'ALP' },
        ],
      }),
    ).toBe(5)
    expect(defaultSplitCountry({ countries: [] })).toBeUndefined()
  })

  test('the whole matrix is shaded in equal-count steps, by rank (ADR-0031)', () => {
    const at = (outcome: string, code: number, estimate: number | null) => ({
      ...testRow({ group: { outcome, country_code: code }, estimate }),
    })
    // Fourteen cells over two columns, a long low tail (as Sweden's 2.76
    // in religious life): equal steps would bury the rest in the darkest.
    const rows = [
      at('REL_LIFE', 1, 2.76),
      at('REL_LIFE', 2, 4),
      ...[8.6, 8.7, 8.8, 8.9, 9, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6].map((value, index) =>
        at('GOOD_PERSON', index + 3, value),
      ),
      at('GOOD_PERSON', 20, null),
    ]
    const steps = matrixSteps(rows)!
    expect(steps.lo).toBe(2.76)
    expect(steps.hi).toBe(9.6)
    const shades = [2.76, 4, 8.6, 8.7, 8.8, 8.9, 9, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6].map(steps.step)
    // The lowest the lightest, the highest the deepest, every shade used,
    // about two cells each.
    expect(shades[0]).toBe(0)
    expect(shades[shades.length - 1]).toBe(6)
    expect(new Set(shades).size).toBe(7)
    for (let shade = 0; shade < 7; shade += 1) {
      expect(shades.filter((value) => value === shade).length).toBeLessThanOrEqual(3)
    }
    // Ties share a shade; the key's cuts are where each step begins.
    expect(steps.step(9)).toBe(steps.step(9))
    expect(steps.cuts).toHaveLength(6)
    expect(
      steps.cuts.every((cut, index) => index === 0 || cut >= (steps.cuts[index - 1] ?? 0)),
    ).toBe(true)
    // No estimate: no steps (the cells are untinted).
    expect(matrixSteps([at('REL_LIFE', 1, null)])).toBeUndefined()
  })

  test('a ramp tint names its ink; the accent tints and "no cell" keep the page ink', () => {
    expect(tintInk('var(--seq-700)')).toBe('var(--seq-700-ink)')
    expect(tintInk('var(--div-n5)')).toBe('var(--div-n5-ink)')
    expect(tintInk('var(--div-0)')).toBe('var(--div-0-ink)')
    expect(tintInk('color-mix(in srgb, var(--accent) 20%, transparent)')).toBeUndefined()
    expect(tintInk('transparent')).toBeUndefined()
  })

  test('a column is labelled by its short label, else its name without "Importance:"', () => {
    expect(itemLabel(money)).toBe('Money')
    expect(itemLabel(relation)).toBe('Good relationships')
    expect(itemLabel(midyear('GOOD_PERSON', 'Importance: being a good person'))).toBe(
      'Being a good person',
    )
    // Only a leading "Importance:" goes; any other name is kept, capitalized.
    expect(itemLabel(midyear('NATURE', 'connected to nature'))).toBe('Connected to nature')
    expect(itemLabel(midyear('X', 'Importance of money'))).toBe('Importance of money')
    // A catalog short label wins when it is set.
    expect(itemLabel({ ...money, short_label: 'Wealth' })).toBe('Wealth')
    expect(itemLabel({ ...money, short_label: ' ' })).toBe('Money')
  })

  test('the narrowest column: every label in at most N lines, never narrower than a word', () => {
    // One unit per character, spaces included.
    const measure = (text: string) => text.length
    expect(narrowestWrap(['aaaa bb cc', 'dddddd'], measure, 3)).toBe(6)
    expect(narrowestWrap(['aaaa bb cc', 'dddddd'], measure, 2)).toBe(6)
    expect(narrowestWrap(['aaaa bb cc', 'dddddd'], measure, 1)).toBe(10)
    // Three lines bind before the longest word does.
    expect(narrowestWrap(['a b c d e f'], measure, 3)).toBe(3)
    expect(narrowestWrap(['Religious or spiritual life', 'Money'], measure, 3)).toBe(12)
    expect(narrowestWrap([], measure, 3)).toBe(0)
  })

  test('rankingRows stamps each item and can keep one country', () => {
    const rows = rankingRows(
      [byCountry('MONEY', 0), byCountry('GOOD_RELATION', 1)],
      [money, relation],
      [22],
    )
    expect(rows.map((row) => [row.group['outcome'], row.group['country_code']])).toEqual([
      ['MONEY', 22],
      ['GOOD_RELATION', 22],
    ])
  })
})

describe('the importance charts’ sentence', () => {
  const answer = (code: number, label: string) => ({
    code,
    label,
    wave: null,
    country_code: null,
    is_nonresponse: false,
  })
  const detail: VariableDetail = {
    ...money,
    value_labels: [
      answer(0, 'Not at all important'),
      answer(5, ''),
      answer(10, 'Extremely important'),
    ],
    missingness: [],
    scoring: null,
    components: [],
  }

  test('counts the items and says what the scale’s ends mean, in the server’s words', () => {
    expect(importanceLine(7, money, detail)).toBe(
      'Seven things, each rated from 0 (not at all important) to 10 (extremely important).',
    )
    expect(importanceLine(1, money, detail)).toBe(
      'One thing, rated from 0 (not at all important) to 10 (extremely important).',
    )
  })

  test('without labels, the numbers alone — never a word the server did not send', () => {
    expect(importanceLine(7, money, undefined)).toBe('Seven things, each rated from 0 to 10.')
    expect(
      importanceLine(7, money, { ...detail, value_labels: [answer(0, 'Not at all important')] }),
    ).toBe('Seven things, each rated from 0 (not at all important) to 10.')
  })
})

describe('What Matters view', () => {
  test('the ranking by country as one matrix, alone on screen under the view switcher — no jargon', async () => {
    const calls = mockFetch(tier)
    const router = await renderAt('/what-matters')
    // A labelled group, not an image: its labels are sort buttons (ADR-0026).
    const ranking = await screen.findByRole('group', {
      name: /How important people rate 2 items in each of 2 countries, as a matrix: a row per country, a column per item, Midyear/,
    })
    // Its spoken summary gives the extreme cells by country and item, and
    // where every number is — no keyboard reads the grid yet (H2).
    expect(ranking.getAttribute('aria-label')).toMatch(
      /Highest: United States, Good relationships 8\.00; lowest: Testland, Money 6\.00\. Every number, with its 95% CI and n, is in the CSV \(Download\)\.$/,
    )
    // One matrix: a row per country, a column per item (catalog order),
    // every cell a mean with the interval and n in its tooltip.
    const matrix = within(ranking).getByRole('table')
    expect(
      within(matrix)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['Country', 'Money\u00a0▼', 'Good relationships'])
    // One width for every column, the labels wrapping over it; the scale
    // is said once, in the heading (ADR-0038): what was rated, then the
    // statistic and when — the order is the column's own ▼.
    expect(matrix).toHaveAttribute('data-fixed')
    expect(matrix.getAttribute('style')).toContain('--heat-column: 98px')
    const figure = screen.getByRole('figure')
    const lead = within(figure).getByText('Two things, each rated from 0 to 10.')
    const line = within(figure).getByText('Mean score · Midyear survey, Nov 2023–Dec 2024')
    expect(lead.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // The links beside the title, no empty row of controls under it.
    expect(
      within(figure.querySelector('[data-beside]') as HTMLElement).getByRole('button', {
        name: 'Download',
      }),
    ).toBeInTheDocument()
    expect(figure.querySelector('[data-toolbar]')).toBeNull()
    // Highest first by the first column, the first item in the server's
    // order (ADR-0029).
    expect(
      within(matrix)
        .getAllByRole('rowheader')
        .map((th) => th.textContent),
    ).toEqual(['United States', 'Testland'])
    const cells = within(matrix).getAllByRole('cell')
    expect(cells.map((cell) => cell.textContent)).toEqual(['7.00', '8.00', '6.00', '7.00'])
    // The CI and n ride in a styled hover card, at once on hover — never
    // a native title (ADR-0022).
    const first = cells[2] as HTMLElement
    expect(first).not.toHaveAttribute('title')
    expect(first).not.toHaveAttribute('tabindex')
    fireEvent.pointerEnter(first)
    const tip = within(ranking).getByRole('tooltip')
    const lines = [...tip.children].map((line) => line.textContent ?? '')
    expect(lines[0]).toBe('Testland · Money')
    expect(lines[1]).toMatch(/^Mean: 6\.00/)
    expect(lines[2]).toMatch(/^95% CI: \[/)
    expect(lines[3]).toMatch(/^Based on \d[\d,]* people$/)
    fireEvent.pointerLeave(first)
    expect(within(ranking).queryByRole('tooltip')).toBeNull()
    // One range for the whole matrix (F2): 6 to 8 across both columns,
    // so the same 7.00 is the same shade in Money and in Good
    // relationships, and reading across a row reads the order.
    const style = (index: number) => cells[index]?.getAttribute('style') ?? ''
    expect(style(2)).toContain('var(--seq-100)') // Testland, Money, 6.00
    expect(style(0)).toContain('var(--seq-400)') // United States, Money, 7.00
    expect(style(3)).toContain('var(--seq-400)') // Testland, Good relationships, 7.00
    expect(style(1)).toContain('var(--seq-700)') // United States, Good relationships, 8.00
    // The number wears the ink its tint step names (light ink on the
    // deep teal), never the page ink at 1.9:1.
    expect(style(1)).toContain('color: var(--seq-700-ink)')
    expect(style(2)).toContain('color: var(--seq-100-ink)')
    // A legend replaces the caption: the seven ramp tokens, lower to
    // higher (the tokens themselves), the number where each step begins
    // under it — and nothing more: no note on what a shade holds, no
    // line on how to sort (owner, 25 Dec 2026).
    const legend = within(ranking)
      .getByText(/^Lower/)
      .closest('span')?.parentElement as HTMLElement
    expect(legend.textContent).toMatch(/^Lower.*6\.0.*8\.0.*Higher/)
    expect(legend.textContent).toMatch(/Higher, from 6\.0 to 8\.0$/)
    expect(within(ranking).queryByText(/each shade|to sort by it/)).toBeNull()
    expect(within(ranking).queryByText(/each column shaded on its own range/)).toBeNull()
    expect(
      [...legend.querySelectorAll('span[style]')].map((swatch) => swatch.getAttribute('style')),
    ).toEqual(SEQUENTIAL_RAMP.map((token) => `background: ${token};`))
    // Seven steps, the deepest --seq-700: the two deeper shades are
    // Compare two's grid's alone, in the key and in every cell.
    expect(SEQUENTIAL_RAMP).toHaveLength(7)
    expect(SEQUENTIAL_RAMP.at(-1)).toBe('var(--seq-700)')
    expect(ranking.innerHTML).not.toMatch(/--seq-[89]00/)
    expect(within(ranking).queryByText(/deeper tint/i)).toBeNull()
    expect(ranking.getAttribute('aria-label')).not.toMatch(/deeper tint|thing/)
    // No sort drop-down or order buttons: the labels sort (ADR-0026).
    expect(screen.queryByLabelText(/^Sort countries by/)).toBeNull()
    expect(screen.queryByRole('group', { name: 'Order' })).toBeNull()
    // Sorted by the first column: it wears the arrow; the corner is a
    // plain label, never a sort (ADR-0029).
    const [corner, first2, second2] = within(matrix).getAllByRole('columnheader')
    expect(corner).not.toHaveAttribute('aria-sort')
    expect(within(corner as HTMLElement).queryByRole('button')).toBeNull()
    expect(first2).toHaveAttribute('aria-sort', 'descending')
    expect(second2).not.toHaveAttribute('aria-sort')
    // The first column's label again reverses it; another column's label
    // sorts by that one, high first; back to the first column, the URL
    // forgets the default.
    fireEvent.click(within(matrix).getByRole('button', { name: /^Money/ }))
    await waitFor(() => expect(router.state.location.href).toBe('/what-matters?dir=asc'))
    expect(
      within(matrix)
        .getAllByRole('rowheader')
        .map((th) => th.textContent),
    ).toEqual(['Testland', 'United States'])
    fireEvent.click(within(matrix).getByRole('button', { name: /^Good relationships/ }))
    await waitFor(() => expect(router.state.location.href).toBe('/what-matters?sort=GOOD_RELATION'))
    fireEvent.click(within(matrix).getByRole('button', { name: /^Money/ }))
    await waitFor(() => expect(router.state.location.href).toBe('/what-matters'))
    expect(
      within(matrix)
        .getAllByRole('rowheader')
        .map((th) => th.textContent),
    ).toEqual(['United States', 'Testland'])
    // One switcher under the lede picks the view; the section headings
    // and the "On this page" anchors are gone.
    const views = screen.getByRole('group', { name: 'View' })
    expect(
      within(views)
        .getAllByRole('radio')
        .map((radio) => radio.closest('label')?.textContent),
    ).toEqual(['By country', 'Within a country', 'Other questions'])
    expect(within(views).getByRole('radio', { name: 'By country' })).toBeChecked()
    expect(screen.queryByRole('navigation', { name: 'On this page' })).toBeNull()
    // The one h3 is the chart's own title (H16).
    expect(
      screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent),
    ).toEqual(['What matters most, by country'])
    // One figure on screen; the other views mount nothing and fetch
    // nothing — static requests only for the midyear cross-sections.
    expect(document.querySelectorAll('figure')).toHaveLength(1)
    expect(calls.filter((url) => url.includes('/MY/mean_by-country_code.json')).length).toBe(2)
    expect(calls.filter((url) => url.includes('age_band') || url.includes('TIME_MEDIA'))).toEqual(
      [],
    )
    // The crossings section is gone.
    expect(screen.queryByText(/Two things that travel together/)).toBeNull()
    expect(visibleText(screen.getByRole('main'))).not.toMatch(JARGON)
    // The deck says what you can see, then what to do (F18), counting
    // the catalog's items in words — and never the survey's
    // administration modes.
    expect(
      screen.getByText(
        'How important two things are to people — from being a good person to money — in a shorter survey between the two years. Start with a country’s own ranking, or compare countries.',
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        'How important two things are to people. Start with a country’s own ranking.',
      ),
    ).toBeInTheDocument()
    expect(visibleText(screen.getByRole('main'))).not.toMatch(/standalone|combined|administ/i)
  })

  test('Other questions: the first chartable item alone, with its answer levels from the codebook', async () => {
    const calls = mockFetch(tier)
    const router = await renderAt('/what-matters?view=questions')
    expect(
      await screen.findByRole('group', {
        name: /Daily social media time \(share answering “None”/,
      }),
    ).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Showing % who said' })).toBeInTheDocument()
    expect(document.querySelectorAll('figure')).toHaveLength(1)
    expect(screen.queryByRole('img', { name: /as a matrix/ })).toBeNull()
    expect(calls.filter((url) => url.includes('MONEY') || url.includes('GOOD_RELATION'))).toEqual(
      [],
    )
    expect(visibleText(screen.getByRole('main'))).not.toMatch(JARGON)
    // The one question picker (ADR-0029), over this view's own questions:
    // the midyear survey's chartable ones; a pick writes `item`.
    const question = screen.getByRole('button', {
      name: 'Question: Daily social media time — change',
    })
    fireEvent.click(question)
    const dialog = screen.getByRole('dialog', { name: 'Question' })
    expect(
      within(dialog)
        .getAllByRole('option')
        .map((option) => option.getAttribute('aria-label')),
    ).toEqual(['What matters to people, 2', 'Daily social media time', 'Household ran out of food'])
    fireEvent.click(within(dialog).getByRole('option', { name: 'Household ran out of food' }))
    await waitFor(() =>
      expect(router.state.location.searchStr).toBe('?view=questions&item=FOOD_INSECURE'),
    )
  })

  test('the question bars: Country then Split by within a country; Question for the others (ADR-0029)', async () => {
    mockFetch(tier)
    await renderAt('/what-matters?view=within')
    await screen.findByText('United States by age band')
    expect(barLabels()).toEqual(['Country', 'Split by'])
    cleanup()
    await renderAt('/what-matters?view=questions')
    await screen.findByRole('button', { name: /^Question: / })
    expect(barLabels()).toEqual(['Question'])
  })

  test('within a country with no split: its items as one list, most important first', async () => {
    const calls = mockFetch(tier)
    await renderAt('/what-matters?view=within&by=none')
    const list = await screen.findByRole('group', {
      name: /^United States: how important people rate 2 items, most important first/,
    })
    expect(list.getAttribute('aria-label')).toContain(
      'Most important: Good relationships 8.00; least: Money 7.00.',
    )
    // The rows top to bottom, by value: the items' labels, high first.
    const labels = [...list.querySelectorAll('svg [aria-label="y-axis tick label"] text')].map(
      (text) => text.textContent,
    )
    expect(labels).toEqual(['Good relationships', 'Money'])
    expect(screen.getByText('United States: what matters most')).toBeInTheDocument()
    // The same two lines under it, and the key beside them.
    const figure = screen.getByRole('figure')
    expect(within(figure).getByText('Two things, each rated from 0 to 10.')).toBeInTheDocument()
    expect(
      within(figure).getByText('Mean score · Midyear survey, Nov 2023–Dec 2024'),
    ).toBeInTheDocument()
    expect(
      within(figure.querySelector('[data-beside]') as HTMLElement).getByText('mean'),
    ).toBeInTheDocument()
    expect((screen.getByLabelText(/^Split by/) as HTMLSelectElement).value).toBe('none')
    // The by-country files answer it; no split is fetched.
    expect(calls.filter((url) => url.includes('/MY/mean_by-country_code.json')).length).toBe(2)
    expect(calls.filter((url) => url.includes('age_band'))).toEqual([])
    expect(document.querySelectorAll('figure')).toHaveLength(1)
  })

  test('an old anchor link opens its view and drops the hash', async () => {
    mockFetch(tier)
    const router = await renderAt('/what-matters#other-questions')
    expect(
      await screen.findByRole('group', { name: /Daily social media time/ }),
    ).toBeInTheDocument()
    await waitFor(() => expect(router.state.location.hash).toBe(''))
    expect(router.state.location.search).toMatchObject({ view: 'questions' })
    expect(router.state.location.href).toBe('/what-matters?view=questions')
  })

  test('switching views keeps each view’s own settings', async () => {
    mockFetch(tier)
    const router = await renderAt('/what-matters?view=questions&item=TIME_MEDIA&level=3&sort=MONEY')
    await screen.findByRole('group', { name: /share answering “More than an hour”/ })
    fireEvent.click(screen.getByRole('radio', { name: 'By country' }))
    const ranking = await screen.findByRole('group', {
      name: /in each of 2 countries, as a matrix/,
    })
    expect(
      within(within(ranking).getByRole('table'))
        .getAllByRole('rowheader')
        .map((th) => th.textContent),
    ).toEqual(['United States', 'Testland'])
    expect(router.state.location.href).toBe('/what-matters?item=TIME_MEDIA&level=3&sort=MONEY')
    fireEvent.click(screen.getByRole('radio', { name: 'Other questions' }))
    expect(
      await screen.findByRole('group', { name: /share answering “More than an hour”/ }),
    ).toBeInTheDocument()
    expect(router.state.location.href).toBe(
      '/what-matters?view=questions&item=TIME_MEDIA&level=3&sort=MONEY',
    )
  })

  test('sorting by an item reorders the rows, high to low, and marks its column', async () => {
    mockFetch(tier)
    await renderAt('/what-matters?sort=MONEY')
    const ranking = await screen.findByRole('group', {
      name: /in each of 2 countries, as a matrix/,
    })
    const matrix = within(ranking).getByRole('table')
    expect(
      within(matrix)
        .getAllByRole('rowheader')
        .map((th) => th.textContent),
    ).toEqual(['United States', 'Testland'])
    const [, moneyHeader, relationHeader] = within(matrix).getAllByRole('columnheader')
    expect(moneyHeader?.textContent).toBe('Money\u00a0▼')
    expect(moneyHeader).toHaveAttribute('aria-sort', 'descending')
    expect(relationHeader).not.toHaveAttribute('aria-sort')
    expect(relationHeader?.textContent).toBe('Good relationships')
  })

  test('a tap opens a cell’s tooltip and keeps it; a tap elsewhere closes it', async () => {
    // jsdom has no PointerEvent: a MouseEvent that carries pointerType.
    vi.stubGlobal(
      'PointerEvent',
      class extends MouseEvent {
        readonly pointerType: string
        constructor(type: string, init: PointerEventInit = {}) {
          super(type, init)
          this.pointerType = init.pointerType ?? ''
        }
      },
    )
    mockFetch(tier)
    await renderAt('/what-matters')
    const ranking = await screen.findByRole('group', {
      name: /in each of 2 countries, as a matrix/,
    })
    const cells = within(within(ranking).getByRole('table')).getAllByRole('cell')
    const [, second, third] = cells as HTMLElement[]
    const touch = { pointerType: 'touch' }
    fireEvent.pointerUp(second as HTMLElement, touch)
    expect(within(ranking).getByRole('tooltip').textContent).toContain(
      'United States · Good relationships',
    )
    // The finger lifting off is no reason to close it.
    fireEvent.pointerLeave(second as HTMLElement, touch)
    expect(within(ranking).getByRole('tooltip')).toBeInTheDocument()
    // A tap on another cell moves it; the same cell again closes it.
    fireEvent.pointerUp(third as HTMLElement, touch)
    expect(within(ranking).getByRole('tooltip').textContent).toContain('Testland · Money')
    fireEvent.pointerUp(third as HTMLElement, touch)
    expect(within(ranking).queryByRole('tooltip')).toBeNull()
    // A tap anywhere but a cell closes an open one.
    fireEvent.pointerUp(second as HTMLElement, touch)
    fireEvent.pointerDown(document.body, touch)
    expect(within(ranking).queryByRole('tooltip')).toBeNull()
  })

  test('low to high flips the marker', async () => {
    mockFetch(tier)
    await renderAt('/what-matters?sort=MONEY&dir=asc')
    const ranking = await screen.findByRole('group', {
      name: /in each of 2 countries, as a matrix/,
    })
    const matrix = within(ranking).getByRole('table')
    expect(
      within(matrix)
        .getAllByRole('rowheader')
        .map((th) => th.textContent),
    ).toEqual(['Testland', 'United States'])
    const money = within(matrix).getByRole('columnheader', { name: /Money/ })
    expect(money.textContent).toBe('Money\u00a0▲')
    expect(money).toHaveAttribute('aria-sort', 'ascending')
  })

  test('the other questions sort on their own: the matrix order never reaches them', async () => {
    mockFetch(tier)
    const order = async (path: string) => {
      await renderAt(path)
      const chart = await screen.findByRole('group', { name: /Daily social media time/ })
      // The rows in the order the chart draws them: its row labels.
      const labels = chart.querySelectorAll('svg [aria-label="y-axis tick label"] text')
      const countries = [...labels].map((label) => label.textContent)
      cleanup()
      return countries
    }
    // By value, high first (Atlas's default) — whatever the matrix's sort.
    expect(await order('/what-matters?view=questions&sort=name&dir=desc')).toEqual([
      'United States',
      'Testland',
    ])
    expect(await order('/what-matters?view=questions&sort=MONEY&dir=asc')).toEqual([
      'United States',
      'Testland',
    ])
    expect(await order('/what-matters?view=questions&qdir=asc')).toEqual([
      'Testland',
      'United States',
    ])
    // An old A–Z link reads as the value order, highest first (ADR-0029).
    expect(await order('/what-matters?view=questions&qsort=name&qdir=asc')).toEqual([
      'United States',
      'Testland',
    ])
  })

  test('the other questions’ value label reverses the order and writes qdir; there is no A–Z', async () => {
    mockFetch(tier)
    const router = await renderAt('/what-matters?view=questions&sort=MONEY')
    await screen.findByRole('group', { name: /Daily social media time/ })
    expect(screen.queryByRole('group', { name: 'Sort' })).toBeNull()
    expect(screen.queryByRole('group', { name: 'Order' })).toBeNull()
    expect(screen.queryByText('A–Z')).toBeNull()
    // The value column's label: the statistic's own word, a sort button
    // that says its order (H16).
    fireEvent.click(screen.getByRole('button', { name: 'Sort: Share, highest first' }))
    await waitFor(() =>
      expect(router.state.location.href).toBe('/what-matters?view=questions&sort=MONEY&qdir=asc'),
    )
    expect(screen.getByRole('button', { name: 'Sort: Share, lowest first' })).toBeInTheDocument()
  })

  test('Within a country: the United States by default, its age bands as the matrix’s rows', async () => {
    mockFetch(tier)
    const router = await renderAt('/what-matters?view=within')
    // A group, not an image: its labels are sort buttons.
    const split = await screen.findByRole('group', {
      name: /United States: how important people rate 2 items, as a matrix: a row per age band, a column per item/,
    })
    expect(screen.getByText('United States by age band')).toBeInTheDocument()
    expect(split.getAttribute('aria-label')).toMatch(
      /Highest: 25–29, (Money|Good relationships) 6\.22; lowest: 18–24, (Money|Good relationships) 5\.22\. Every number, with its 95% CI and n, is in the CSV \(Download\)\.$/,
    )
    const matrix = within(split).getByRole('table')
    expect(
      within(matrix)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['Age band\u00a0▲', 'Money', 'Good relationships'])
    expect(
      within(matrix)
        .getAllByRole('rowheader')
        .map((th) => th.textContent),
    ).toEqual(['18–24', '25–29'])
    const cells = within(matrix).getAllByRole('cell')
    expect(cells.map((cell) => cell.textContent)).toEqual(['5.22', '5.22', '6.22', '6.22'])
    // One scale across the groups and the columns, by rank (ADR-0031):
    // the two tied lows share a lighter shade, the two tied highs a deeper.
    expect(cells[0]?.getAttribute('style')).toContain('var(--seq-200)')
    expect(cells[1]?.getAttribute('style')).toContain('var(--seq-200)')
    expect(cells[2]?.getAttribute('style')).toContain('var(--seq-600)')
    expect(within(split).queryByText(/each column shaded on its own range/)).toBeNull()
    expect(within(split).queryByText(/each shade|to sort by it/)).toBeNull()
    // The country select starts on the United States: no "Choose a
    // country…" option, no hint; one figure on screen.
    const country = screen.getByLabelText(/^Country/) as HTMLSelectElement
    expect(country.value).toBe('22')
    // Both selects sit under their labels.
    for (const [select, label] of [
      [country, 'Country'],
      [screen.getByLabelText(/^Split by/), 'Split by'],
    ] as const) {
      expect(select.closest('label')?.className).toContain('field')
      expect(select.closest('label')?.firstElementChild?.textContent).toBe(label)
    }
    expect([...country.options].map((option) => option.textContent)).toEqual([
      'Testland',
      'United States',
    ])
    expect(screen.queryByText(/Choose a country/)).toBeNull()
    expect(document.querySelectorAll('figure')).toHaveLength(1)
    // Another country joins the URL; the default leaves it.
    fireEvent.change(country, { target: { value: '1' } })
    await waitFor(() =>
      expect(router.state.location.href).toBe('/what-matters?view=within&country=1'),
    )
    expect(await screen.findByText('Testland by age band')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(/^Country/), { target: { value: '22' } })
    await waitFor(() => expect(router.state.location.href).toBe('/what-matters?view=within'))
  })

  test('the Within a country tab opens on the ranking (by=none); a bare link keeps its split (F16)', async () => {
    mockFetch(tier)
    const router = await renderAt('/what-matters')
    await screen.findByRole('group', { name: /in each of 2 countries, as a matrix/ })
    fireEvent.click(screen.getByRole('radio', { name: 'Within a country' }))
    await waitFor(() =>
      expect(router.state.location.href).toBe('/what-matters?view=within&by=none'),
    )
    // The first thing shown is the country's own ranking.
    expect(
      await screen.findByRole('group', {
        name: /^United States: how important people rate 2 items, most important first/,
      }),
    ).toBeInTheDocument()
    const split = screen.getByLabelText(/^Split by/) as HTMLSelectElement
    expect(split.value).toBe('none')
    expect(split.selectedOptions[0]?.textContent).toBe('Nothing — one ranked list')
    // A split from here is a split; back to nothing, the URL says so.
    fireEvent.change(split, { target: { value: 'age_band' } })
    await waitFor(() => expect(router.state.location.href).toBe('/what-matters?view=within'))
  })

  test('Within a country: a group with no rows is omitted; one with no estimate stays', async () => {
    mockFetch(tier)
    await renderAt('/what-matters?view=within&by=gender')
    const us = await screen.findByRole('group', { name: /United States: .* a row per gender/ })
    expect(
      within(us)
        .getAllByRole('rowheader')
        .map((th) => th.textContent),
    ).toEqual(['Male', 'Female'])
    expect(
      within(us)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['7.00', '7.00', '—', '—'])
    cleanup()
    await renderAt('/what-matters?view=within&by=gender&country=1')
    const testland = await screen.findByRole('group', { name: /Testland: .* a row per gender/ })
    expect(
      within(testland)
        .getAllByRole('rowheader')
        .map((th) => th.textContent),
    ).toEqual(['Male'])
  })

  test('within a country: an item’s label sorts the groups, the demographic’s goes back to their own order (ADR-0026)', async () => {
    // By age, Money falls and Good relationships rises; 40–49 gave no
    // answer on Money.
    const bands = ['18-24', '25-29', '30-39', '40-49']
    const split = (outcome: string, values: (number | null)[]) =>
      testResponse(
        values.map((estimate, index) =>
          testRow({ group: { country_code: 22, age_band: bands[index] as string }, estimate }),
        ),
        { outcome, waves: ['MY'], by: ['country_code', 'age_band'] },
      )
    const meta = {
      ...testMeta,
      breakdown_labels: {
        ...testMeta.breakdown_labels,
        age_band: {
          display_name: 'Age band',
          levels: bands.map((value) => ({ value, label: value.replace('-', '–') })),
        },
      },
    }
    mockFetch({
      ...tier,
      '/data/meta.json': meta,
      '/data/v1/MONEY/MY/mean_by-country_code-age_band.json': split('MONEY', [6, 8, 7, null]),
      '/data/v1/GOOD_RELATION/MY/mean_by-country_code-age_band.json': split(
        'GOOD_RELATION',
        [5, 5, 9, 7],
      ),
    })
    const router = await renderAt('/what-matters?view=within')
    const chart = await screen.findByRole('group', { name: /a row per age band/ })
    const bandsShown = () =>
      within(chart)
        .getAllByRole('rowheader')
        .map((th) => th.textContent)
    const sorted = () =>
      within(chart)
        .getAllByRole('columnheader')
        .filter((th) => th.hasAttribute('aria-sort'))
        .map((th) => [th.textContent, th.getAttribute('aria-sort')])
    const click = (name: RegExp) => fireEvent.click(within(chart).getByRole('button', { name }))
    const href = async (query: string) =>
      waitFor(() => expect(router.state.location.href).toBe(`/what-matters?view=within${query}`))
    // It opens in the bands' own order, the corner saying so.
    expect(bandsShown()).toEqual(['18–24', '25–29', '30–39', '40–49'])
    expect(sorted()).toEqual([['Age band\u00a0▲', 'ascending']])
    // An item's label: highest first; a band without an estimate is last
    // either way. Again: lowest first.
    click(/^Money/)
    await href('&gsort=MONEY')
    expect(bandsShown()).toEqual(['25–29', '30–39', '18–24', '40–49'])
    expect(sorted()).toEqual([['Money\u00a0▼', 'descending']])
    click(/^Money/)
    await href('&gsort=MONEY&gdir=asc')
    expect(bandsShown()).toEqual(['18–24', '30–39', '25–29', '40–49'])
    // Another item starts highest first; ties keep the bands' order.
    click(/^Good relationships/)
    await href('&gsort=GOOD_RELATION')
    expect(bandsShown()).toEqual(['30–39', '40–49', '18–24', '25–29'])
    // The corner: back to young to old, then old to young.
    click(/^Age band/)
    await href('')
    expect(bandsShown()).toEqual(['18–24', '25–29', '30–39', '40–49'])
    click(/^Age band/)
    await href('&gdir=desc')
    expect(bandsShown()).toEqual(['40–49', '30–39', '25–29', '18–24'])
    expect(sorted()).toEqual([['Age band\u00a0▼', 'descending']])
    // Another split starts in its own order; the reversal was the ages'.
    fireEvent.change(screen.getByLabelText(/^Split by/), { target: { value: 'gender' } })
    await href('&by=gender')
  })

  test('the split’s order is its own: the matrix’s sort leaves it alone, and an unknown item reads as the groups’ order', async () => {
    mockFetch(tier)
    await renderAt('/what-matters?view=within&sort=MONEY&dir=asc&gsort=NOT_AN_ITEM&gdir=desc')
    const chart = await screen.findByRole('group', { name: /a row per age band/ })
    expect(within(chart).getByRole('columnheader', { name: /^Age band/ })).toHaveAttribute(
      'aria-sort',
      'ascending',
    )
    expect(within(chart).getByRole('columnheader', { name: /^Money/ })).not.toHaveAttribute(
      'aria-sort',
    )
  })

  test('the level control re-renders the item', async () => {
    mockFetch(tier)
    await renderAt('/what-matters?view=questions&level=3')
    expect(
      await screen.findByRole('group', { name: /share answering “More than an hour”/ }),
    ).toBeInTheDocument()
  })
})
