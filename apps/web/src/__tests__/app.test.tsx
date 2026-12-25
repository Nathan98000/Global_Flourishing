// The shell end to end: static-first boot, honest banners scoped to the
// data views, the deck line, the one question picker, the question on
// the page, coverage on Y2 (derived scores included), empty-state
// precedence for an unknown measure, invalid-param notices, 404.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryHistory } from '@tanstack/react-router'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { resetNegativePathCache } from '../api/staticFirst'
import type { ApiHealth, VariableDetail, VariableSummary } from '../api/types'
import { tipText } from '../charts/theme'
import { barLabels } from '../test-utils/bar'
import { createAppRouter } from '../router'
import {
  attendVariable,
  happyVariable,
  sfiVariable,
  testMeta,
  testResponse,
  testRow,
} from '../test-utils/fixtures'

const okHealth: ApiHealth = {
  status: 'ok',
  service: 'flourish-atlas-api',
  version: '0.2.0',
  git_sha: 'abc1234def',
  data: 'ok',
  data_version: 'test.1.0.0',
}

const sfiByCountry = testResponse(
  [
    testRow({ group: { country_code: 1 }, estimate: 6.9, ci_lo: 6.8, ci_hi: 7.0, n: 100 }),
    testRow({ group: { country_code: 22 }, estimate: 7.4, ci_lo: 7.3, ci_hi: 7.5, n: 200 }),
  ],
  { outcome: 'sfi' },
)

const happyByCountry = testResponse([testRow({ group: { country_code: 1 } })], {
  outcome: 'HAPPY',
})

// A derived score ships no missingness rows — coverage must still appear.
const sfiDetail: VariableDetail = {
  ...sfiVariable,
  value_labels: [],
  missingness: [],
  scoring: 'The mean of the 12 questions below, computed when at least 10 are answered; 0–10.',
  components: [
    {
      name: 'HAPPY',
      display_name: 'Happiness',
      wording: 'How would you rate: happiness?',
      value_labels: [
        { code: 0, label: 'Worst', wave: null, country_code: null, is_nonresponse: false },
      ],
    },
  ],
}

const happyDetail: VariableDetail = {
  ...happyVariable,
  value_labels: [],
  missingness: [],
  scoring: null,
  components: [],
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
        if (value instanceof Error) throw value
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

/** A derived score whose catalog family is `derived`, which the picker
 * lists under Mental health (ADR-0018). */
const phq2Variable = {
  ...sfiVariable,
  name: 'phq2_score',
  display_name: 'Depression screening score (PHQ-2)',
  label: 'Sum of the two PHQ-2 items rescored 0–3 each; 0–6.',
  scale_type: 'count',
  direction: 'lower_better',
  min: 0,
  max: 6,
}

const staticTier: Routes = {
  '/data/meta.json': testMeta,
  '/data/variables.json': { variables: [sfiVariable, happyVariable, phq2Variable] },
  '/data/v1/sfi/variable.json': sfiDetail,
  '/data/v1/sfi/Y1/mean_by-country_code.json': sfiByCountry,
  '/data/v1/sfi/Y2/mean_by-country_code.json': sfiByCountry,
  '/data/v1/HAPPY/variable.json': happyDetail,
  '/data/v1/HAPPY/Y1/mean_by-country_code.json': happyByCountry,
  '/data/v1/HAPPY/Y2/mean_by-country_code.json': happyByCountry,
  '/health': okHealth,
}

afterEach(() => {
  vi.unstubAllGlobals()
  resetNegativePathCache()
  // The picker's recently used list lives in this tab's storage.
  window.sessionStorage.clear()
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

test('the shell renders nav, the deck line, and a footer with the citation and how to read the charts', async () => {
  mockFetch(staticTier)
  await renderAt('/')
  const nav = await screen.findByRole('navigation', { name: 'Main' })
  // Phase 6 nav order less Compare (ADR-0017) and the Codebook, which
  // Methods links to instead (ADR-0021) — seven items.
  expect(
    within(nav)
      .getAllByRole('link')
      .map((link) => link.textContent),
  ).toEqual(['Atlas', 'Change', 'What Matters', 'Correlates', 'US States', 'Segments', 'Methods'])
  // The deck says what you can see, then what to do (F5, F18); the
  // count, from meta, sits in its own ink-colored span (§6).
  const deck = await screen.findByText(
    /rated their own lives in 2024, from the Global Flourishing Study\. Choose a question to compare countries\./,
  )
  expect(deck).toHaveTextContent(/^How people in 2 countries rated their own lives/)
  expect(within(deck).getByText('2 countries')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /Global Flourishing Study/ })).toHaveAttribute(
    'href',
    'https://doi.org/10.17605/OSF.IO/3JTZ8',
  )
  // The footer carries the citation (decision 5) and, since the 21 Oct
  // review, a link to how to read the charts — nothing else.
  const footer = screen.getByRole('contentinfo')
  expect(within(footer).getByRole('link', { name: 'How to read the charts' })).toHaveAttribute(
    'href',
    '/methods#how-to-read-the-charts',
  )
  expect(within(footer).getAllByRole('link')).toHaveLength(2)
  expect(screen.queryByText(/data version/)).toBeNull()
  expect(screen.queryByText(/associations, not causes/)).toBeNull()
  // One light theme (ADR-0023): no theme switch in the header.
  expect(screen.queryByRole('button', { name: /Switch to (dark|light)/ })).toBeNull()
})

/** The statistics keep their names (owner, 22 Oct 2026): Mean, Median,
 * Distribution, Share, 95% CI — never these. */
const RENAMED = /\bAverage\b|Middle value|All answers|likely range/

test('no control, subtitle or card renames a statistic: Mean, Median, Distribution, 95% CI', async () => {
  mockFetch(staticTier)
  await renderAt('/')
  await screen.findByRole('group', { name: /United States/ })
  const main = screen.getByRole('main')
  expect(within(main).getByText(/^Mean score, 0–10/)).toBeInTheDocument()
  expect(main.textContent).not.toMatch(RENAMED)
  // The Show options name the statistics.
  const show = screen.getByRole('group', { name: 'Show' })
  expect(
    within(show)
      .getAllByRole('radio')
      .map((radio) => radio.closest('label')?.textContent),
  ).toEqual(['Mean', 'Distribution', 'Median'])
  // Every card's words, for every statistic the pages show.
  const range = { min: 0, max: 10 }
  for (const stat of ['mean', 'quantile', 'proportion', 'change', 'change_share', 'pearson_r']) {
    const card = tipText(testRow({ stat, estimate: 0.5, ci_lo: 0.4, ci_hi: 0.6 }), 'Testland', {
      range,
      answer: 'Yes',
    })
    expect(card).not.toMatch(RENAMED)
  }
  expect(tipText(testRow({ stat: 'mean' }), 'Testland', { range })).toMatch(/^Testland\nMean: /)
  expect(tipText(testRow({ stat: 'mean' }), 'Testland')).toMatch(/95% CI: \[/)
})

test('the Atlas renders from the static tier, question on the page, no line under the chart', async () => {
  const calls = mockFetch(staticTier)
  await renderAt('/')
  await screen.findByRole('group', { name: /United States/ })
  // The wording (here a derived score's description) is on the page, not
  // behind a button (decision 3).
  expect(within(screen.getByRole('figure')).getByText(/Mean of 12 questions/)).toBeInTheDocument()
  // No footnote under the chart (ADR-0024): the cards name the CI's level.
  expect(screen.queryByText(/Lines are 95% confidence intervals/)).toBeNull()
  expect(screen.queryByRole('link', { name: 'How these numbers are made' })).toBeNull()
  expect(screen.queryByText(/withheld|flagged|true value/)).toBeNull()
  expect(calls.some((url) => url.includes('/v1/aggregate'))).toBe(false)
})

test('a categorical question shows every answer, country by country, from its share file', async () => {
  const attendDetail: VariableDetail = {
    ...attendVariable,
    value_labels: ['Weekly', 'Sometimes', 'Never'].map((label, index) => ({
      code: index + 1,
      label,
      wave: null,
      country_code: null,
      is_nonresponse: false,
    })),
    missingness: [],
    scoring: null,
    components: [],
  }
  // Every answer's share for both countries: Testland mostly "Weekly",
  // the United States mostly "Never".
  const shares: Record<number, number[]> = { 1: [0.6, 0.3, 0.1], 22: [0.2, 0.3, 0.5] }
  const proportion = testResponse(
    Object.entries(shares).flatMap(([code, values]) =>
      values.map((estimate, index) =>
        testRow({
          group: { country_code: Number(code) },
          stat: 'proportion',
          level: index + 1,
          estimate,
          ci_lo: estimate - 0.02,
          ci_hi: estimate + 0.02,
        }),
      ),
    ),
    { outcome: 'ATTEND_SVCS', stat: 'proportion' },
  )
  const calls = mockFetch({
    ...staticTier,
    '/data/variables.json': { variables: [sfiVariable, happyVariable, attendVariable] },
    '/data/v1/ATTEND_SVCS/variable.json': attendDetail,
    '/data/v1/ATTEND_SVCS/Y2/proportion_by-country_code.json': proportion,
  })
  const router = await renderAt('/?outcome=ATTEND_SVCS')
  // Share is the default; Distribution is offered beside it.
  const statistic = await screen.findByRole('group', { name: 'Show' })
  expect(within(statistic).getByLabelText('Share')).toBeChecked()
  fireEvent.click(within(statistic).getByLabelText('Distribution'))
  await waitFor(() => expect(router.state.location.searchStr).toContain('stat=distribution'))
  // One stacked bar per country, a segment per answer, keyed in the
  // codebook's order; sorted by the first answer's share, high first.
  const figure = await screen.findByRole('img', { name: /the share giving each of 3 answers/ })
  expect(
    within(screen.getByRole('list', { name: 'Answers' }))
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual(['Weekly', 'Sometimes', 'Never'])
  // The line says what is drawn; the select beside Show, the order.
  expect(screen.getByText('Share giving each answer · 2024')).toBeInTheDocument()
  expect(screen.getByRole('status').textContent).toContain(
    'share giving each answer · 2024 · all countries · by “Weekly”, highest first',
  )
  const svg = figure.querySelector('svg') as SVGSVGElement
  expect(svg.querySelectorAll('g[aria-label="bar"] rect')).toHaveLength(6)
  expect(
    [...svg.querySelectorAll('[aria-label="y-axis tick label"] text')].map((t) => t.textContent),
  ).toEqual(['Testland', 'United States'])
  // Sorted by another answer, the order follows it.
  fireEvent.click(
    within(screen.getByRole('group', { name: 'Ordered by % who said' })).getByLabelText('Never'),
  )
  await waitFor(() =>
    expect(
      [
        ...svg.ownerDocument.querySelectorAll('figure svg [aria-label="y-axis tick label"] text'),
      ].map((t) => t.textContent),
    ).toEqual(['United States', 'Testland']),
  )
  // The share file serves it: no distribution request for a categorical item.
  expect(calls.some((url) => url.includes('ATTEND_SVCS/Y2/distribution'))).toBe(false)
  expect(calls.filter((url) => url.includes('ATTEND_SVCS/Y2/proportion')).length).toBeGreaterThan(0)
})

test('the one question picker: closed, the question and its wording; open, topics and search (ADR-0029)', async () => {
  mockFetch({
    ...staticTier,
    '/data/v1/sfi/Y1/mean_by-country_code.json': sfiByCountry,
  })
  const router = await renderAt('/?level=2')
  // Closed: one button — the short name in bold and "Change" (the chart
  // under it gives the wording, G13); its name says what it is.
  const trigger = await screen.findByRole('button', {
    name: 'Question: Secure Flourishing Index — change',
  })
  expect(trigger).toHaveTextContent(/^Secure Flourishing IndexChange$/)
  expect(screen.queryByLabelText('Topic')).toBeNull()
  expect(screen.queryByLabelText('Measure')).toBeNull()
  // Open: the panel browses the question's own topic, with counts; the
  // PHQ-2 and GAD-2 scores are listed under Mental health (ADR-0018).
  fireEvent.click(trigger)
  const dialog = screen.getByRole('dialog', { name: 'Question' })
  const topics = within(dialog).getByRole('listbox', { name: 'Topics' })
  expect(
    within(topics)
      .getAllByRole('option')
      .map((option) => option.textContent),
  ).toEqual(['Flourishing index & its domains1', 'Wellbeing1', 'Mental health1'])
  expect(within(topics).getByRole('option', { name: /Flourishing index/ })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  // Search finds a question in any topic; picking it writes `outcome`
  // and clears `level`, exactly as the old picker did.
  fireEvent.change(within(dialog).getByRole('searchbox'), { target: { value: 'happiness' } })
  fireEvent.click(within(dialog).getByRole('option', { name: /^Happiness/ }))
  await waitFor(() => expect(router.state.location.searchStr).toBe('?outcome=HAPPY'))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(await screen.findByText('Happiness', { selector: 'figcaption *' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Question: Happiness — change' })).toHaveFocus()
})

test('the question bar: the same order on every page — what, then when and where (ADR-0029); the Atlas has no Year (ADR-0037)', async () => {
  mockFetch(staticTier)
  await renderAt('/')
  await screen.findByRole('button', { name: /^Question: / })
  expect(barLabels()).toEqual(['Question', 'Countries'])
  for (const year of ['2023', 'Midyear', '2024']) {
    expect(screen.queryByRole('radio', { name: year })).toBeNull()
  }
  cleanup()
  await renderAt('/segments')
  await screen.findByRole('button', { name: /^Question: / })
  expect(barLabels()).toEqual(['Question', 'Split by', 'then by', 'Year', 'Countries'])
  // Segments' deck in the same voice (F18), never "estimates, cut finer".
  expect(
    screen.getByText(
      'One question, split into groups of people — by age, gender, income and more — country by country.',
    ),
  ).toBeInTheDocument()
  expect(screen.queryByText(/cut finer/)).toBeNull()
})

test('a topic in the URL opens the picker on that topic; a pick clears it', async () => {
  mockFetch(staticTier)
  const router = await renderAt('/?topic=wellbeing')
  fireEvent.click(
    await screen.findByRole('button', { name: 'Question: Secure Flourishing Index — change' }),
  )
  const dialog = screen.getByRole('dialog', { name: 'Question' })
  expect(within(dialog).getByRole('option', { name: /^Wellbeing/ })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  const wellbeing = within(dialog).getByRole('listbox', { name: 'Wellbeing questions' })
  expect(within(wellbeing).getAllByRole('option')).toHaveLength(1)
  fireEvent.click(within(wellbeing).getByRole('option', { name: /^Happiness/ }))
  await waitFor(() => expect(router.state.location.searchStr).toBe('?outcome=HAPPY'))
})

test('Segments has the same picker; a pick keeps the split', async () => {
  mockFetch(staticTier)
  const router = await renderAt('/segments?by=gender')
  fireEvent.click(
    await screen.findByRole('button', { name: 'Question: Secure Flourishing Index — change' }),
  )
  const dialog = screen.getByRole('dialog', { name: 'Question' })
  fireEvent.change(within(dialog).getByRole('searchbox'), { target: { value: 'happi' } })
  fireEvent.click(within(dialog).getByRole('option', { name: /^Happiness/ }))
  await waitFor(() => expect(router.state.location.searchStr).toBe('?outcome=HAPPY&by=gender'))
})

test("the Atlas says what changed: the subtitle's words and a count of countries (H3)", async () => {
  mockFetch(staticTier)
  const router = await renderAt('/')
  const status = await screen.findByText(/^Updated: /)
  expect(status).toHaveAttribute('role', 'status')
  expect(status.textContent).toBe(
    'Updated: Secure Flourishing Index — mean score, 0–10 · 2024 · all countries · highest first. 2 countries.',
  )
  // Reversing the order changes the words, so a listener hears it.
  fireEvent.click(screen.getByRole('button', { name: 'Sort: Mean, highest first' }))
  await waitFor(() => expect(router.state.location.searchStr).toBe('?dir=asc'))
  await waitFor(() => expect(status.textContent).toContain('· lowest first. 2 countries.'))
  cleanup()
  // One country: "1 country", never "1 rows".
  await renderAt('/?countries=1')
  expect((await screen.findByText(/^Updated: /)).textContent).toBe(
    'Updated: Secure Flourishing Index — mean score, 0–10 · 2024 · 1 country · highest first. 1 country.',
  )
})

test('the nav carries the question, and its year, to the pages that can show it (H10)', async () => {
  const byCountry = (codes: number[]) =>
    testResponse(
      codes.map((code) => testRow({ group: { country_code: code }, estimate: 7 })),
      { outcome: 'HAPPY', waves: ['Y2'] },
    )
  const onceOnly = {
    ...happyVariable,
    name: 'ONCE',
    display_name: 'Asked once',
    waves_available: ['Y2'],
  }
  mockFetch({
    ...staticTier,
    '/data/variables.json': { variables: [sfiVariable, happyVariable, onceOnly] },
    '/data/v1/HAPPY/Y2/mean_by-country_code.json': byCountry([1, 22]),
    '/data/v1/ONCE/Y2/mean_by-country_code.json': byCountry([1]),
  })
  await renderAt('/?outcome=HAPPY')
  const nav = screen.getByRole('navigation', { name: 'Main' })
  const href = (name: string) => within(nav).getByRole('link', { name }).getAttribute('href')
  await waitFor(() => expect(href('US States')).toBe('/states?outcome=HAPPY&wave=Y2'))
  expect(href('Atlas')).toBe('/?outcome=HAPPY')
  expect(href('Segments')).toBe('/segments?outcome=HAPPY&wave=Y2')
  // Change takes no year; Correlates, What Matters and Methods stay plain.
  expect(href('Change')).toBe('/change?outcome=HAPPY')
  expect(href('Correlates')).toBe('/correlates')
  expect(href('What Matters')).toBe('/what-matters')
  expect(href('Methods')).toBe('/methods')
  cleanup()
  // A question asked once has no Change to show, and one the United States
  // did not answer has no US States: those links carry nothing.
  await renderAt('/?outcome=ONCE')
  const again = screen.getByRole('navigation', { name: 'Main' })
  await waitFor(() =>
    expect(within(again).getByRole('link', { name: 'Atlas' })).toHaveAttribute(
      'href',
      '/?outcome=ONCE',
    ),
  )
  await screen.findAllByText('Testland')
  expect(within(again).getByRole('link', { name: 'Change' })).toHaveAttribute('href', '/change')
  expect(within(again).getByRole('link', { name: 'US States' })).toHaveAttribute('href', '/states')
})

test('the year travels with the default question too, whose URL names only the year (H10)', async () => {
  mockFetch({
    ...staticTier,
    '/data/v1/sfi/Y2/mean_by-country_code.json': testResponse(
      [1, 22].map((code) => testRow({ group: { country_code: code }, estimate: 7 })),
      { outcome: 'sfi', waves: ['Y2'] },
    ),
  })
  await renderAt('/')
  const nav = screen.getByRole('navigation', { name: 'Main' })
  const href = (name: string) => within(nav).getByRole('link', { name }).getAttribute('href')
  await waitFor(() => expect(href('US States')).toBe('/states?wave=Y2'))
  expect(href('Segments')).toBe('/segments?wave=Y2')
  expect(href('Atlas')).toBe('/')
  // Change takes no year, and the default question needs no naming.
  expect(href('Change')).toBe('/change')
  cleanup()
  // At Segments' default year the links stay plain: nothing to carry.
  await renderAt('/segments')
  await screen.findByRole('button', { name: /^Question: / })
  const plain = screen.getByRole('navigation', { name: 'Main' })
  for (const [name, to] of [
    ['Atlas', '/'],
    ['US States', '/states'],
    ['Segments', '/segments'],
  ]) {
    expect(within(plain).getByRole('link', { name })).toHaveAttribute('href', to)
  }
})

test('Segments with two splits on a phone: one country at a time, stepped from the summary line (H11)', async () => {
  stubViewport((query) => query.includes('40rem'))
  const cells = [1, 22].flatMap((code) =>
    [1, 2].flatMap((gender) =>
      ['18-24', '25-29'].map((band) =>
        testRow({
          group: { country_code: code, gender, age_band: band },
          estimate: code === 22 ? 8 : 6,
        }),
      ),
    ),
  )
  mockFetch({
    ...staticTier,
    '/v1/aggregate': testResponse(cells, { by: ['country_code', 'gender', 'age_band'] }),
  })
  const router = await renderAt('/segments?by=gender&by=age_band')
  // The order the panels take (by each country's own estimate).
  const step = await screen.findByText(/ · 1 of 2$/)
  const first = step.textContent?.split(' · ')[0] ?? ''
  const panels = () =>
    [...document.querySelectorAll('[aria-description="panel title"] text')].map(
      (node) => node.textContent,
    )
  expect(panels()).toEqual([first])
  expect(screen.getByRole('button', { name: 'Previous country' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Next country' }))
  const second = await screen.findByText(/ · 2 of 2$/)
  expect(second.textContent?.split(' · ')[0]).not.toBe(first)
  expect(panels()).toHaveLength(1)
  expect(screen.getByRole('button', { name: 'Next country' })).toBeDisabled()
  // View state: the URL keeps what it had.
  expect(router.state.location.searchStr).toBe('?by=gender&by=age_band')
})

test('Segments with one country offers no order for the countries (H17)', async () => {
  mockFetch({
    ...staticTier,
    '/data/v1/sfi/Y1/mean_by-country_code-gender.json': testResponse(
      [
        testRow({ group: { country_code: 1, gender: 1 }, estimate: 7.2 }),
        testRow({ group: { country_code: 22, gender: 1 }, estimate: 8.3 }),
      ],
      { by: ['country_code', 'gender'] },
    ),
  })
  await renderAt('/segments?by=gender&countries=1')
  await screen.findByRole('group', { name: /one panel per country/ })
  expect(screen.queryByLabelText('Order countries')).toBeNull()
  cleanup()
  await renderAt('/segments?by=gender')
  await screen.findByRole('group', { name: /one panel per country/ })
  expect(screen.getByLabelText('Order countries')).toBeInTheDocument()
})

test('a year the question was not asked opens the nearest year it was, with the link notice (H14)', async () => {
  const onceOnly = {
    ...happyVariable,
    name: 'ONCE',
    display_name: 'Asked once',
    waves_available: ['Y1'],
  }
  const calls = mockFetch({
    ...staticTier,
    '/data/variables.json': { variables: [sfiVariable, happyVariable, onceOnly] },
    '/data/v1/ONCE/Y1/mean_by-country_code-age_band.json': testResponse(
      [testRow({ group: { country_code: 1, age_band: 1 } })],
      { outcome: 'ONCE', by: ['country_code', 'age_band'] },
    ),
  })
  const router = await renderAt('/segments?outcome=ONCE&wave=Y2')
  await waitFor(() => expect(router.state.location.searchStr).toBe('?outcome=ONCE'))
  expect(await screen.findByText(/This link asked for something we can’t show/)).toHaveAttribute(
    'data-params',
    'wave',
  )
  expect(await screen.findByText(/^Mean score, 0–10 .*· 2023/)).toBeInTheDocument()
  // No request for the year it lacks, so no refusal to show.
  expect(calls.some((url) => url.includes('ONCE/Y2') || url.includes('wave=Y2'))).toBe(false)
  expect(screen.queryByText(/rejected/)).toBeNull()
  // Choosing another year — or Dismiss — retires the notice.
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
  expect(screen.queryByText(/This link asked for something/)).toBeNull()
})

/** A question asked only in 2023, and one asked only at midyear. */
const earlyVariable = {
  ...happyVariable,
  name: 'EARLY',
  display_name: 'Asked early',
  waves_available: ['Y1'],
}
const midyearVariable = {
  ...happyVariable,
  name: 'MIDDLE',
  display_name: 'Asked midyear',
  waves_available: ['MY'],
}
const threeYears: Routes = {
  ...staticTier,
  '/data/variables.json': {
    variables: [sfiVariable, happyVariable, earlyVariable, midyearVariable],
  },
}

test('the Atlas lists only the questions asked in 2024, and says where the others are (ADR-0037)', async () => {
  mockFetch(threeYears)
  await renderAt('/')
  fireEvent.click(await screen.findByRole('button', { name: /^Question: / }))
  const dialog = screen.getByRole('dialog', { name: 'Question' })
  const search = within(dialog).getByRole('searchbox')
  expect(search).toHaveAttribute('placeholder', 'Search 2 questions')
  fireEvent.change(search, { target: { value: 'asked' } })
  expect(within(dialog).queryByRole('option')).toBeNull()
  expect(
    within(dialog).getByText(
      'No question matches. This page lists the questions asked in 2024; Segments has the other years too.',
    ),
  ).toBeInTheDocument()
  cleanup()
  // Segments still lists every question.
  await renderAt('/segments')
  fireEvent.click(await screen.findByRole('button', { name: /^Question: / }))
  expect(screen.getByRole('searchbox')).toHaveAttribute('placeholder', 'Search 4 questions')
})

test('a link to a question with no 2024 answers says so, with the way to them (ADR-0037)', async () => {
  const calls = mockFetch(threeYears)
  for (const [name, title, year, to] of [
    ['EARLY', 'Asked early', '2023', '/segments?outcome=EARLY'],
    ['MIDDLE', 'Asked midyear', 'the midyear survey', '/segments?outcome=MIDDLE&wave=MY'],
  ]) {
    await renderAt(`/?outcome=${name}`)
    expect(await screen.findByText(`No 2024 answers for “${title}”`)).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: `See its answers from ${year} on Segments` }),
    ).toHaveAttribute('href', to)
    expect(screen.getByRole('button', { name: `Question: ${title} — change` })).toBeInTheDocument()
    expect(screen.queryByRole('figure')).toBeNull()
    cleanup()
  }
  // An old link that named the year too is told once, not twice.
  await renderAt('/?outcome=MIDDLE&wave=MY')
  expect(await screen.findByText('No 2024 answers for “Asked midyear”')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull()
  // Nothing was asked for that could only be refused.
  expect(calls.some((url) => /(EARLY|MIDDLE)\/(Y1|Y2|MY)\/|aggregate/.test(url))).toBe(false)
})

test('from a question the Atlas has no answers to, its nav link stays plain (ADR-0037)', async () => {
  mockFetch(threeYears)
  await renderAt('/segments?outcome=EARLY')
  await screen.findByRole('button', { name: 'Question: Asked early — change' })
  const nav = screen.getByRole('navigation', { name: 'Main' })
  expect(within(nav).getByRole('link', { name: 'Segments' })).toHaveAttribute(
    'href',
    '/segments?outcome=EARLY',
  )
  expect(within(nav).getByRole('link', { name: 'Atlas' })).toHaveAttribute('href', '/')
})

test('an old link to another year opens 2024 and says so; one to 2024 opens it in silence (ADR-0037)', async () => {
  mockFetch(staticTier)
  for (const wave of ['Y1', 'MY']) {
    const router = await renderAt(`/?outcome=HAPPY&wave=${wave}`)
    expect(
      await screen.findByText(
        /^This page shows 2024 answers only; the link asked for another year\./,
      ),
    ).toHaveAttribute('data-params', 'wave')
    expect(await screen.findByText(/^Mean score, 0–10 · 2024/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    await waitFor(() => expect(router.state.location.searchStr).toBe('?outcome=HAPPY'))
    expect(screen.queryByText(/This page shows 2024 answers only/)).toBeNull()
    cleanup()
  }
  const router = await renderAt('/?outcome=HAPPY&wave=Y2')
  expect(await screen.findByText(/^Mean score, 0–10 · 2024/)).toBeInTheDocument()
  expect(router.state.location.searchStr).toBe('?outcome=HAPPY')
  expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull()
})

test('an unknown Codebook name says so in words, with the way back (H14)', async () => {
  mockFetch(staticTier)
  await renderAt('/codebook/NOPE')
  expect(
    await screen.findByText('There’s no question called NOPE in this release'),
  ).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Browse the Codebook' })).toHaveAttribute(
    'href',
    '/codebook',
  )
  expect(screen.queryByText(/HTTP|404|v1\/variables/)).toBeNull()
})

test('chosen countries with no answers say so in place of the chart (H14)', async () => {
  mockFetch({
    ...staticTier,
    '/data/v1/HAPPY/Y2/mean_by-country_code.json': testResponse(
      [
        testRow({ group: { country_code: 1 }, estimate: null, ci_lo: null, ci_hi: null, n: 0 }),
        testRow({ group: { country_code: 22 }, estimate: 7 }),
      ],
      { outcome: 'HAPPY' },
    ),
  })
  await renderAt('/?outcome=HAPPY&countries=1')
  expect(await screen.findByText('Testland has no answers to this question')).toBeInTheDocument()
  expect(screen.queryByRole('figure')).toBeNull()
})

test("Segments' spoken summary names its extreme groups with their values (H2)", async () => {
  mockFetch({
    ...staticTier,
    '/data/v1/sfi/Y1/mean_by-country_code-gender.json': testResponse(
      [
        testRow({ group: { country_code: 1, gender: 1 }, estimate: 7.2 }),
        testRow({ group: { country_code: 1, gender: 2 }, estimate: 6.1 }),
        testRow({ group: { country_code: 22, gender: 1 }, estimate: 8.3 }),
      ],
      { by: ['country_code', 'gender'] },
    ),
  })
  await renderAt('/segments?by=gender')
  const chart = await screen.findByRole('group', {
    name: /one panel per country, a row per gender/,
  })
  // The highest and lowest cell, each by its country and group.
  expect(chart.getAttribute('aria-label')).toMatch(
    /a row per gender\. Highest: United States, Male 8\.30; lowest: Testland, Female 6\.10\.$/,
  )
  // Its status counts countries and groups, never "cells" (H3).
  expect((await screen.findByText(/^Updated: /)).textContent).toBe(
    'Updated: Secure Flourishing Index by gender — mean score, 0–10 · 2023 · all countries · highest first. 2 countries, 3 groups.',
  )
})

test('an unknown measure gets the empty state, not an API error (F4)', async () => {
  const calls = mockFetch(staticTier)
  await renderAt('/?outcome=NOT_A_VARIABLE')
  expect(await screen.findByText('Choose a measure to begin')).toBeInTheDocument()
  expect(screen.getByText(/isn't in this release's codebook/)).toBeInTheDocument()
  // No doomed request, no API-blame.
  expect(screen.queryByRole('alert')).toBeNull()
  expect(calls.some((url) => url.includes('aggregate') || url.includes('NOT_A_VARIABLE'))).toBe(
    false,
  )
})

test('with the API down the Atlas renders with nothing above it; the nav marks the page that needs the service (H6)', async () => {
  const calls = mockFetch({ ...staticTier, '/health': new TypeError('fetch failed') })
  await renderAt('/')
  const nav = screen.getByRole('navigation', { name: 'Main' })
  // The page that needs the live service says so in its link: a compact
  // mark, the reason in full in the link's name.
  expect(
    await within(nav).findByRole('link', {
      name: 'Correlates — needs the live data service, offline right now',
    }),
  ).toHaveTextContent('Correlatesoffline')
  // Change and US States answer from files of their own (ADR-0035).
  for (const name of ['Atlas', 'Change', 'What Matters', 'US States', 'Segments', 'Methods']) {
    expect(within(nav).getByRole('link', { name })).toBeInTheDocument()
  }
  // Nothing is inserted above the page (it pushed the page down), and no
  // band repeats the pages' own messages.
  expect(screen.getByRole('main').previousElementSibling?.tagName).toBe('HEADER')
  expect(screen.queryByText(/Some views need the live data service/)).toBeNull()
  expect(screen.queryByText(/filters (and medians )?are unavailable/)).toBeNull()
  expect((await screen.findAllByText('United States')).length).toBeGreaterThan(0)
  // The health check was tried twice before the service counted as down.
  expect(calls.filter((url) => url.endsWith('/health')).length).toBeGreaterThanOrEqual(2)
})

test('the health check is retried once: a blip does not mark the service offline (H6)', async () => {
  let attempts = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      const json = (value: unknown) =>
        new Response(JSON.stringify(value), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      if (url.endsWith('/health')) {
        attempts += 1
        if (attempts === 1) throw new TypeError('blip')
        return json(okHealth)
      }
      for (const [needle, value] of Object.entries(staticTier)) {
        if (url.includes(needle)) return json(value)
      }
      return new Response('not found', { status: 404 })
    }),
  )
  await renderAt('/')
  await waitFor(() => expect(attempts).toBe(2))
  const nav = screen.getByRole('navigation', { name: 'Main' })
  await waitFor(() =>
    expect(within(nav).getByRole('link', { name: 'Correlates' })).toBeInTheDocument(),
  )
  expect(within(nav).queryByText('offline')).toBeNull()
  expect(await screen.findByRole('radio', { name: 'Median' })).not.toBeDisabled()
})

test('while the service is still waking nothing is called offline (ADR-0036)', async () => {
  let wake: (response: Response) => void = () => undefined
  const asleep = new Promise<Response>((resolve) => {
    wake = resolve
  })
  mockFetch(staticTier)
  const tierFetch = globalThis.fetch
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) =>
      String(input).endsWith('/health') ? asleep : tierFetch(input),
    ),
  )
  await renderAt('/')
  const nav = screen.getByRole('navigation', { name: 'Main' })
  await screen.findByText(/^Mean score, 0–10/)
  expect(within(nav).getByRole('link', { name: 'Correlates' })).toBeInTheDocument()
  expect(within(nav).queryByText('offline')).toBeNull()
  wake(
    new Response(JSON.stringify({ ...okHealth, data: 'absent' }), {
      headers: { 'content-type': 'application/json' },
    }),
  )
  // Only its answer marks the page that needs it.
  expect(await within(nav).findByText('no data')).toBeInTheDocument()
})

test('offline, Median says why it is unavailable, and a median link shows the mean without blame', async () => {
  mockFetch({ ...staticTier, '/health': new TypeError('fetch failed') })
  for (const stat of ['quantile', 'median']) {
    const router = await renderAt(`/?stat=${stat}`)
    expect(
      await screen.findByText(
        'The live data service is offline, so medians can’t be shown right now — showing the mean.',
      ),
    ).toBeInTheDocument()
    // Not the link's fault: no invalid-link notice.
    expect(screen.queryByText(/This link asked for something/)).toBeNull()
    expect(await screen.findByText(/^Mean score, 0–10/)).toBeInTheDocument()
    const median = screen.getByRole('radio', { name: 'Median' })
    expect(median).toBeDisabled()
    expect(median).toHaveAccessibleDescription('Median — needs the live data service.')
    expect(screen.getByRole('radio', { name: 'Mean' })).toBeChecked()
    // The link keeps its ask, for when the service is back.
    expect(router.state.location.searchStr).toBe('?stat=quantile')
    cleanup()
  }
})

test('a disabled year says why in view, and points to the reason (F6)', async () => {
  mockFetch(staticTier)
  await renderAt('/segments')
  const midyear = await screen.findByRole('radio', { name: 'Midyear' })
  expect(midyear).toBeDisabled()
  // The reason sits on the Year label's own line (G14).
  expect(midyear).toHaveAccessibleDescription('Midyear: not asked')
  const reason = screen.getByText('Midyear: not asked')
  expect(reason).toBeVisible()
  expect(reason.closest('fieldset')).toBe(screen.getByRole('group', { name: 'Year' }))
  // No hover-only reason; the open years point nowhere.
  expect(midyear.closest('label')).not.toHaveAttribute('title')
  expect(screen.getByRole('radio', { name: '2023' })).not.toHaveAttribute('aria-describedby')
})

test('an API without a data build marks the nav, with no band above the page', async () => {
  mockFetch({ ...staticTier, '/health': { ...okHealth, data: 'absent', data_version: null } })
  await renderAt('/')
  const nav = screen.getByRole('navigation', { name: 'Main' })
  expect(
    await within(nav).findByRole('link', {
      name: 'Correlates — needs the live data service, which has no data yet',
    }),
  ).toHaveTextContent('Correlatesno data')
  expect(screen.getByRole('main').previousElementSibling?.tagName).toBe('HEADER')
})

test('with no data source at all the shell renders honestly', async () => {
  mockFetch({ '/health': new TypeError('down') })
  await renderAt('/')
  // Bold sits only on the state word (§7), so the phrase spans elements.
  expect(await screen.findByText(/is reachable right now/)).toBeInTheDocument()
  expect(screen.getByText('No data')).toBeInTheDocument()
  expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument()
})

test('Methods leads in plain words: a 95% CI and the people behind each number; the technical sentence is folded', async () => {
  mockFetch(staticTier)
  await renderAt('/methods')
  expect(await screen.findByRole('heading', { level: 2, name: 'Methods' })).toBeInTheDocument()
  const lead = screen.getByText(/^Every number here is estimated from a survey/)
  // The level is the server's (meta.ci_level): wait for it to land.
  await waitFor(() =>
    expect(lead).toHaveTextContent(
      /^Every number here is estimated from a survey, so each comes with a 95% CI — the band drawn through each dot — and the number of people behind it\./,
    ),
  )
  // "Survey-weighted, design-based" lives in the Confidence intervals
  // section's "For the technically minded" fold, not in the lead.
  expect(lead).not.toHaveTextContent(/survey-weighted|design-based/)
  // The thin mark is taught where the lead says every cell is shown.
  expect(lead).toHaveTextContent(
    'a hollow dot (or bar) and an asterisk mark a number few people are behind; its interval runs long',
  )
  // The sidebar speaks of years, not waves.
  expect(
    screen.getByText(/how many people answered it in each country and year\./),
  ).toBeInTheDocument()
  const fold = screen.getByText(/survey-weighted estimate/).closest('details')
  expect(fold?.querySelector('summary')).toHaveTextContent('For the technically minded')
  expect(screen.queryByText(/likely range/)).toBeNull()
})

test('the offline banner stays off Methods and the 404 page (F13)', async () => {
  mockFetch({ ...staticTier, '/health': new TypeError('fetch failed') })
  await renderAt('/methods')
  expect(await screen.findByRole('heading', { level: 2, name: 'Methods' })).toBeInTheDocument()
  expect(screen.queryByText(/Live data service is/)).toBeNull()
})

test('invalid search params degrade to defaults with a visible notice', async () => {
  mockFetch(staticTier)
  await renderAt('/?wave=Y9&sort=pie')
  const notice = await screen.findByText(/This link asked for something we can’t show/)
  expect(notice).toHaveTextContent(
    'This link asked for something we can’t show; showing the default instead. Dismiss',
  )
  expect(notice).toHaveAttribute('data-params', 'wave,sort')
  // The view still renders the default query, not a crash.
  expect((await screen.findAllByText('United States')).length).toBeGreaterThan(0)
})

test('the notice lists every rejected parameter and dismiss clears the URL (F5)', async () => {
  mockFetch(staticTier)
  const router = await renderAt('/?wave=Y9&stat=banana')
  // Both rejected params are listed — and stay listed across the
  // router's own URL rebuilds, because the rejected raws stay in the
  // URL until dismissed.
  expect(await screen.findByText(/This link asked for something/)).toHaveAttribute(
    'data-params',
    'wave,stat',
  )
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
  await waitFor(() => expect(screen.queryByText(/This link asked for something/)).toBeNull())
  expect(router.state.location.searchStr).toBe('')
})

test('a derived score explains itself in the Codebook (item 11)', async () => {
  mockFetch(staticTier)
  await renderAt('/codebook/sfi')
  expect(await screen.findByText('How it is scored')).toBeInTheDocument()
  expect(
    screen.getByText(/mean of the 12 questions below, computed when at least 10 are answered/),
  ).toBeInTheDocument()
  expect(screen.getByText('The questions behind it')).toBeInTheDocument()
  // Each component question renders with its exact wording and its
  // answers in words (G7); the codes wait in the fold.
  expect(screen.getByText('How would you rate: happiness?')).toBeInTheDocument()
  const fold = screen.getByText('For the technically minded').closest('details') as HTMLElement
  expect(fold).not.toHaveAttribute('open')
  const outside = [...document.querySelectorAll('li, p')].filter(
    (node) => !fold.contains(node) && /Worst/.test(node.textContent ?? ''),
  )
  expect(outside.length).toBeGreaterThan(0)
  expect(within(fold).getAllByText('Worst').length).toBeGreaterThan(0)
})

test('a codebook entry’s tables each sit in a box that scrolls sideways on a phone', async () => {
  // The value labels and "Answered, by country and wave": a label with
  // nowhere to break can be wider than a phone — its box scrolls, the
  // page never does (journey 11 holds the widths).
  mockFetch({
    ...staticTier,
    '/data/v1/HAPPY/variable.json': {
      ...happyDetail,
      value_labels: [
        { code: 0, label: 'Worst', wave: null, country_code: null, is_nonresponse: false },
      ],
      missingness: [
        {
          country_code: 1,
          wave: 'Y1',
          n_present: 60,
          n_valid: 60,
          n_dk: 0,
          n_refused: 0,
          n_skipped: 0,
        },
      ],
    } satisfies VariableDetail,
  })
  await renderAt('/codebook/HAPPY')
  expect(await screen.findByText('Value labels')).toBeInTheDocument()
  const tables = screen.getAllByRole('table')
  expect(tables).toHaveLength(2)
  for (const table of tables) {
    expect(table.parentElement?.className).toContain('tableScroll')
  }
})

test('unknown routes render the not-found page', async () => {
  mockFetch(staticTier)
  await renderAt('/nowhere')
  expect(await screen.findByText('Page not found')).toBeInTheDocument()
})

// --- Visual-redesign behaviours (Sept 2026, §6/§8) ---

test('a screening flag: its link counts its two questions, its line names a share, and no empty row of controls', async () => {
  const flag: VariableSummary = {
    ...sfiVariable,
    name: 'phq2_positive',
    display_name: 'Depression screening positive (PHQ-2)',
    label: 'Screens positive when the two answers add up to 3 or more.',
    scale_type: 'binary',
    min: 0,
    max: 1,
    default_stat: 'proportion',
  }
  const part = (name: string) => ({ name, display_name: name, wording: null, value_labels: [] })
  mockFetch({
    ...staticTier,
    '/data/variables.json': { variables: [sfiVariable, happyVariable, flag] },
    '/data/v1/phq2_positive/variable.json': {
      ...flag,
      value_labels: [],
      missingness: [],
      scoring: null,
      components: [part('DEPRESSED'), part('INTEREST')],
    },
    '/data/v1/phq2_positive/Y2/proportion_by-country_code.json': testResponse(
      [testRow({ stat: 'proportion', level: 1, estimate: 0.2, ci_lo: 0.18, ci_hi: 0.22 })],
      { outcome: 'phq2_positive', stat: 'proportion' },
    ),
  })
  await renderAt('/?outcome=phq2_positive')
  expect(await screen.findByText('Share of people · 2024')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'See both questions →' })).toHaveAttribute(
    'href',
    '/codebook/phq2_positive',
  )
  expect(screen.queryByText(/twelve/)).toBeNull()
  const figure = screen.getByRole('figure')
  expect(figure.querySelector('[data-toolbar]')).toBeNull()
  expect(
    within(figure.querySelector('[data-beside]') as HTMLElement).getByText('share'),
  ).toBeInTheDocument()
})

test('the chart header: a heading — question, one line, the links beside the title — and a row with Show and the key (ADR-0029, ADR-0038)', async () => {
  mockFetch(staticTier)
  const router = await renderAt('/')
  // The line says what is drawn and when; the whole state is announced.
  await screen.findByText('Mean score, 0–10 · 2024')
  expect(screen.getByRole('status').textContent).toContain(
    'mean score, 0–10 · 2024 · all countries · highest first',
  )
  const figure = screen.getByRole('figure')
  // The key: the mark and its interval, by name.
  expect(within(figure).getByText('mean')).toBeInTheDocument()
  expect(within(figure).getByText('95% CI')).toBeInTheDocument()
  // The toolbar: the page's display control and the key; the two links
  // are beside the title.
  const toolbar = figure.querySelector('[data-toolbar]') as HTMLElement
  const beside = figure.querySelector('[data-beside]') as HTMLElement
  expect(within(toolbar).getByRole('group', { name: 'Show' })).toBeInTheDocument()
  expect(within(toolbar).getByText('mean')).toBeInTheDocument()
  expect(within(beside).getByRole('link', { name: 'How to read this chart' })).toHaveAttribute(
    'href',
    '/methods#how-to-read-the-charts',
  )
  // One "Download" (F17): closed, then CSV and PNG. The CSV is built
  // from the chart's own rows on every tier (G8), so both are buttons.
  const download = within(beside).getByRole('button', { name: 'Download' })
  expect(download).toHaveAttribute('aria-expanded', 'false')
  expect(
    within(beside).getByRole('button', { name: 'Download CSV', hidden: true }),
  ).not.toBeVisible()
  fireEvent.click(download)
  expect(download).toHaveAttribute('aria-expanded', 'true')
  expect(within(beside).getByRole('button', { name: 'Download CSV' })).toBeVisible()
  expect(within(beside).getByRole('button', { name: 'Download PNG' })).toBeVisible()
  fireEvent.keyDown(download, { key: 'Escape' })
  expect(download).toHaveAttribute('aria-expanded', 'false')
  expect(download).toHaveFocus()
  // The tab order: the question bar, the heading, the toolbar, the chart.
  const order = [
    screen.getByRole('button', { name: /^Question: / }),
    download,
    within(toolbar).getAllByRole('radio')[0] as HTMLElement,
    within(figure).getByRole('group', { name: /by country/ }),
  ]
  for (let at = 1; at < order.length; at += 1) {
    expect(
      (order[at - 1] as HTMLElement).compareDocumentPosition(order[at] as HTMLElement) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  }
  // A Show choice writes `stat` as before, and the subtitle follows.
  fireEvent.click(within(toolbar).getByLabelText('Distribution'))
  await waitFor(() => expect(router.state.location.searchStr).toBe('?stat=distribution'))
})

test('the codebook table wears topic names, hides the Chartable header, links "Chart it" by question (§6, H16)', async () => {
  mockFetch(staticTier)
  await renderAt('/codebook')
  await screen.findByText(/\d+ questions/)
  // Family cells and the filter render display names, never raw codes.
  expect(screen.getAllByText('Wellbeing').length).toBeGreaterThan(0)
  expect(screen.queryByText('wellbeing')).toBeNull()
  // The header text survives for screen readers (visually hidden).
  expect(screen.getByText('Chartable')).toBeInTheDocument()
  // Each "Chart it →" is named by its question, not 161 times the same.
  expect(screen.getByRole('link', { name: 'Chart it: Happiness' })).toHaveTextContent('Chart it →')
  expect(screen.queryByRole('link', { name: 'Chart it →' })).toBeNull()
  // The page's title is its h2 (one h1 per page: the wordmark).
  expect(screen.getByRole('heading', { level: 2, name: 'Codebook' })).toBeInTheDocument()
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
})

function stubViewport(matcher: (query: string) => boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: matcher(query),
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  }))
}

test('on a phone: the question, then one line with Options; the sheet holds Show and Countries (ADR-0029)', async () => {
  stubViewport((query) => query.includes('40rem'))
  mockFetch(staticTier)
  const router = await renderAt('/')
  // The subtitle leaves to the summary line what it says (G3).
  await screen.findByText('Mean score, 0–10 · 2024')
  // No fold: the bar holds the question alone.
  expect(screen.queryByText(/More options/)).toBeNull()
  expect(barLabels()).toEqual(['Question'])
  // The chart's header holds no toolbar row on a phone (G3): its controls
  // and its links wait in the sheet, its key reads with the column labels.
  const figure = screen.getByRole('figure')
  expect(figure.querySelector('[data-toolbar]')).toBeNull()
  expect(within(figure).queryByRole('link', { name: 'How to read this chart' })).toBeNull()
  // One line says how the chart is drawn, in the controls' words.
  expect(screen.getByText('Mean · all countries · highest first')).toBeInTheDocument()
  const options = screen.getByRole('button', { name: 'Options' })
  expect(options).toHaveAttribute('aria-haspopup', 'dialog')
  fireEvent.click(options)
  const sheet = screen.getByRole('dialog', { name: 'Chart options' })
  expect(sheet).toHaveAttribute('aria-modal', 'true')
  // Focus moves in, to the first control: Show's first option.
  const show = within(sheet).getByRole('group', { name: 'Show' })
  expect(within(show).getByRole('radio', { name: 'Mean' })).toHaveFocus()
  // Show, then Countries, in place (no popover).
  expect(within(sheet).getByRole('radio', { name: 'All countries' })).toBeChecked()
  expect(sheet.querySelector('details')).toBeNull()
  // At its foot, the chart's links (G3).
  expect(within(sheet).getByRole('link', { name: 'How to read this chart' })).toBeInTheDocument()
  expect(within(sheet).getByRole('button', { name: 'Download CSV' })).toBeInTheDocument()
  expect(within(sheet).getByRole('button', { name: 'Download PNG' })).toBeInTheDocument()
  // Escape closes it; focus returns to Options.
  fireEvent.keyDown(sheet, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(options).toHaveFocus()
  // A choice in the sheet writes the URL as the toolbar's did; Done closes.
  fireEvent.click(options)
  fireEvent.click(
    within(screen.getByRole('dialog', { name: 'Chart options' })).getByLabelText('Distribution'),
  )
  await waitFor(() => expect(router.state.location.searchStr).toBe('?stat=distribution'))
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('button', { name: 'Options' })).toHaveFocus()
})

test('on a phone the secondary three nav items collapse behind "More" (type unchanged)', async () => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      // A phone: below both the display-option fold and the nav fold.
      matches: query === '(max-width: 40rem)' || query === '(max-width: 50rem)',
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    })),
  )
  mockFetch(staticTier)
  await renderAt('/codebook')
  const nav = await screen.findByRole('navigation', { name: 'Main' })
  // The primary four are inline; the rest sit inside the disclosure.
  const inline = within(nav)
    .getAllByRole('link')
    .map((link) => link.textContent)
  expect(inline).toEqual([
    'Atlas',
    'Change',
    'What Matters',
    'Correlates',
    'US States',
    'Segments',
    'Methods',
  ])
  const more = within(nav).getByText('More')
  expect(more.closest('details')).not.toBeNull()
  // A codebook page is reached from Methods, which lives inside "More":
  // the summary and Methods both read active (ADR-0021).
  expect(more).toHaveAttribute('data-status', 'active')
  const methods = within(nav).getByRole('link', { name: 'Methods' })
  expect(methods.closest('details')).not.toBeNull()
  expect(methods).toHaveAttribute('data-status', 'active')
  expect(within(nav).queryByRole('link', { name: 'Codebook' })).toBeNull()
  expect(within(nav).getByRole('link', { name: 'Atlas' }).closest('details')).toBeNull()
})

test('one /health per page load: an API-only view warms the instance with the boot check itself (H18)', async () => {
  const atlasCalls = mockFetch(staticTier)
  await renderAt('/')
  await screen.findAllByText(/rated their own lives/)
  await waitFor(() => expect(atlasCalls.filter((url) => url.endsWith('/health'))).toHaveLength(1))
  cleanup()

  const changeCalls = mockFetch(staticTier)
  await renderAt('/change')
  expect(await screen.findByRole('heading', { name: 'Change' })).toBeInTheDocument()
  // The boot check is the warm-up: no second request beside it.
  await waitFor(() => expect(changeCalls.filter((url) => url.endsWith('/health'))).toHaveLength(1))
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(changeCalls.filter((url) => url.endsWith('/health'))).toHaveLength(1)
  // The outage banner is scoped to data views: the new routes count.
  expect(screen.queryByText(/Every view on this deployment/)).toBeNull()
})

test('the Phase 5 routes exist, parse their URL state and say what they are', async () => {
  mockFetch(staticTier)
  for (const [path, heading] of [
    ['/change?via=MY', 'Change'],
    ['/what-matters?by=gender', 'What Matters'],
    ['/states?wave=Y2&adj=true', 'US States'],
  ] as const) {
    const router = await renderAt(path)
    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(path.split('?')[0])
    cleanup()
  }
  // Bad params degrade with the notice, never a crash.
  await renderAt('/states?view=globe')
  expect(await screen.findByText(/This link asked for something/)).toHaveAttribute(
    'data-params',
    'view',
  )
})

test('an old Compare link lands on Segments with its outcome and wave, and no notice', async () => {
  mockFetch(staticTier)
  for (const [path, href, outcome] of [
    // sfi is the Segments default, so the address omits it (defaults
    // never reach the URL); the view still shows sfi.
    ['/compare?outcome=sfi&countries=1,2', '/segments', 'sfi'],
    [
      '/compare?countries=1,22&wave=Y2&by=gender&outcome=HAPPY&topic=wellbeing',
      '/segments?outcome=HAPPY&wave=Y2',
      'HAPPY',
    ],
    // Invalid values are dropped silently, like every other param.
    ['/compare?outcome=HAPPY&wave=Y9', '/segments?outcome=HAPPY', 'HAPPY'],
  ] as const) {
    const router = await renderAt(path)
    expect(await screen.findByRole('heading', { name: 'Segments' })).toBeInTheDocument()
    await waitFor(() => expect(router.state.location.href).toBe(href))
    // Compare's countries and split did not come along.
    expect(router.state.matches.at(-1)?.search).toMatchObject({
      outcome,
      countries: [],
      by: ['age_band'],
    })
    expect(screen.queryByText(/This link asked for something/)).toBeNull()
    cleanup()
  }
})

test('an old Breakdowns link lands on Segments with every param it carried', async () => {
  mockFetch(staticTier)
  for (const [path, href] of [
    ['/breakdowns?by=gender', '/segments?by=gender'],
    [
      '/breakdowns?outcome=HAPPY&wave=Y2&by=gender&sort=gap&countries=1%2C22',
      '/segments?outcome=HAPPY&wave=Y2&by=gender&sort=gap&countries=1%2C22',
    ],
    // An old A–Z order opens the value order, unannounced (ADR-0029):
    // `name` is never written again.
    ['/breakdowns?outcome=HAPPY&by=gender&sort=name&dir=asc', '/segments?outcome=HAPPY&by=gender'],
  ] as const) {
    const router = await renderAt(path)
    expect(await screen.findByRole('heading', { name: 'Segments' })).toBeInTheDocument()
    await waitFor(() => expect(router.state.location.href).toBe(href))
    expect(document.title).toBe('Segments — Flourish Atlas')
    cleanup()
  }
  // A bad value rides along too, and Segments flags it as Breakdowns did.
  const router = await renderAt('/breakdowns?wave=Y9')
  await waitFor(() => expect(router.state.location.href).toBe('/segments?wave=Y9'))
  expect(await screen.findByText(/This link asked for something/)).toHaveAttribute(
    'data-params',
    'wave',
  )
})
