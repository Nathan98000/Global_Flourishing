// One render test per chart against synthetic fixtures: the marks exist,
// labels come from meta, suppression renders in place, colors are token
// vars (never hex), so tokens.css alone colors the SVG.

import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import { capitalize } from '../charts/ChartFigure'
import { BAR_LABEL_ROOM, CrossTab, LINE, crossTabLayout, type Measurer } from '../charts/CrossTab'
import { labelGutter } from '../charts/ChangeDots'
import { Histogram, thinnedTicks } from '../charts/Histogram'
import {
  TIP_OPTIONS,
  answered,
  ciLine,
  people,
  sizeLine,
  tipText,
  valueLine,
} from '../charts/theme'
import { TipCardText } from '../charts/TipCard'
import { fillTipCard } from '../charts/tipLines'
import { LABEL_CAP, RankedBar, rankEntries, textMeasurer, wrapLabel } from '../charts/RankedBar'
import { readableRowName } from '../charts/readableRows'
import { SmallMultiples, facetOrder, panelTicks } from '../charts/SmallMultiples'
import { MAX_ANSWERS, StackedShares, answerShades } from '../charts/StackedShares'
import {
  CSV_SENTENCE,
  listWords,
  summarizeCells,
  summarizeDistribution,
  summarizeExtremes,
} from '../charts/summary'
import { chartWidth, usePlot } from '../charts/usePlot'
import {
  attendVariable,
  happyVariable,
  sfiVariable,
  testMeta,
  testResponseMeta,
  testRow,
} from '../test-utils/fixtures'

const rows = [
  testRow({ group: { country_code: 22 }, estimate: 7.4, ci_lo: 7.3, ci_hi: 7.5 }),
  testRow({ group: { country_code: 1 }, estimate: 6.9, ci_lo: 6.8, ci_hi: 7.0, n: 73 }),
  // A 3-person cell: shown like any other (ADR-0011), but a lone PSU
  // yields no computable interval — the dot draws without a whisker.
  testRow({
    group: { country_code: 24 },
    estimate: 6.2,
    se: null,
    ci_lo: null,
    ci_hi: null,
    n: 3,
  }),
]

/** A text's y in the outermost SVG: the translate() of it and of its
 * ancestors — Plot positions axis labels through nested transforms — and
 * the place of a plot nested in another (a Segments panel). */
function absoluteY(node: Element): number {
  return absolute(node, 2, 'y')
}

/** A text's x in the outermost SVG, like absoluteY. */
function absoluteX(node: Element): number {
  return absolute(node, 1, 'x')
}

function absolute(node: Element, group: 1 | 2, attribute: 'x' | 'y'): number {
  let at = 0
  for (let el: Element | null = node; el; el = el.parentElement) {
    if (el.tagName === 'svg') {
      if (el.parentElement?.closest('svg') == null) break
      at += Number(el.getAttribute(attribute) ?? 0)
      continue
    }
    const match = /translate\(([-\d.]+),\s*([-\d.]+)\)/.exec(el.getAttribute('transform') ?? '')
    if (match) at += Number(match[group])
  }
  return at
}

/** A tick label's horizontal extent: about 6.6 px a glyph of the 11 px
 * plot text, placed by its text-anchor (inherited from its group). */
function labelExtent(node: Element): [number, number] {
  const width = (node.textContent ?? '').length * 6.6
  const x = absoluteX(node)
  const anchor = node.closest('[text-anchor]')?.getAttribute('text-anchor') ?? 'middle'
  if (anchor === 'start') return [x, x + width]
  if (anchor === 'end') return [x - width, x]
  return [x - width / 2, x + width / 2]
}

/** Every pair of neighbouring tick labels on one row of panels leaves a
 * gap — across facets too, where "10" and "0" once read "100" (F15). */
function expectTickLabelsApart(svg: SVGSVGElement) {
  const labels = [...svg.querySelectorAll('[aria-description="panel tick label"] text')]
  expect(labels.length).toBeGreaterThan(0)
  const rows = new Map<number, [number, number][]>()
  for (const label of labels) {
    const y = Math.round(absoluteY(label))
    rows.set(y, [...(rows.get(y) ?? []), labelExtent(label)])
  }
  for (const extents of rows.values()) {
    extents.sort((a, b) => a[0] - b[0])
    extents.slice(1).forEach((extent, index) => {
      expect(extent[0], 'a gap before the next tick label').toBeGreaterThanOrEqual(
        (extents[index] as [number, number])[1] + 4,
      )
    })
  }
}

const metaWithHK = {
  ...testMeta,
  countries: [...testMeta.countries, { code: 24, name: 'Hong Kong', iso3: 'HKG' }],
}

describe('rankEntries', () => {
  test('keeps the input order — sorting is sortRows.ts, shared with the table', () => {
    const entries = rankEntries(rows, metaWithHK)
    expect(entries.map((entry) => entry.label)).toEqual(['United States', 'Testland', 'Hong Kong'])
  })
})

describe('RankedBar', () => {
  // Means near the top of a 0–10 scale, where halves crowd a phone.
  const highRows = [
    testRow({ group: { country_code: 1 }, estimate: 9.6, ci_lo: 9.3, ci_hi: 9.9 }),
    testRow({ group: { country_code: 22 }, estimate: 8.9, ci_lo: 8.6, ci_hi: 9.2 }),
  ]
  test.each([
    [896, 'finer than whole units', (ticks: string[]) => ticks.some((tick) => tick.includes('.'))],
    [358, 'every whole unit', (ticks: string[]) => ticks.join(' ') === '8 9 10'],
  ])('at %i px a 0–10 mean ticks %s — whole units on a phone (F22)', (available, _, expected) => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    )
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(() => ({ width: available }) as DOMRect)
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    try {
      const { container } = render(
        <RankedBar
          rows={highRows}
          meta={testMeta}
          responseMeta={testResponseMeta()}
          variable={happyVariable}
          color="var(--sfi-happiness)"
        />,
      )
      const ticks = [...container.querySelectorAll('[aria-label="x-axis tick label"] text')].map(
        (node) => node.textContent,
      )
      expect(expected(ticks as string[]), ticks.join(' ')).toBe(true)
      // On a phone the label gutter holds "New Hampshire" at 13.5px: the
      // track, and its first tick, start 112 px in.
      if (available < 480) {
        const first = container.querySelector('[aria-label="x-axis tick label"] text') as Element
        expect(absoluteX(first)).toBeGreaterThanOrEqual(112)
      }
    } finally {
      canvas.mockRestore()
      rect.mockRestore()
      vi.unstubAllGlobals()
    }
  })

  test('0–10 means render as dot + CI on a fitted window, every row labelled', () => {
    const { container } = render(
      <RankedBar
        rows={rows}
        meta={metaWithHK}
        responseMeta={testResponseMeta()}
        variable={happyVariable}
        color="var(--sfi-happiness)"
      />,
    )
    const svg = container.querySelector('svg')
    expect(svg).not.toBeNull()
    const text = svg?.textContent ?? ''
    expect(text).toContain('United States')
    expect(text).toContain('Hong Kong')
    // Every cell appears, small ones included, with no flag or
    // withheld state (ADR-0011); every row carries its value (F16).
    expect(text).toContain('7.40')
    expect(text).toContain('6.90')
    expect(text).toContain('6.20')
    expect(text).not.toMatch(/withheld|†/)
    // The mark is a dot, not a zero-based bar (F1) — all three rows,
    // the interval-less one included…
    expect(svg?.querySelectorAll('circle')).toHaveLength(3)
    // …at the size given, 9px across — not run through Plot's own size
    // scale (ADR-0034) — solid, with no ring…
    const dots = [...(svg?.querySelectorAll('circle') ?? [])]
    expect(dots.map((dot) => dot.getAttribute('r'))).toEqual(['4.5', '4.5', '4.5'])
    expect(dots.map((dot) => dot.getAttribute('stroke'))).toEqual(['none', 'none', 'none'])
    // …but only the two computable intervals draw their line, 3px wide,
    // neutral under a dot in a domain hue.
    const line = svg?.querySelector('[aria-label="rule"] g[stroke]')
    expect(line?.getAttribute('stroke')).toBe('var(--interval-neutral)')
    expect(line?.getAttribute('stroke-width')).toBe('3')
    expect(
      [...(svg?.querySelectorAll('[aria-label="rule"] line') ?? [])].length,
    ).toBeLessThanOrEqual(2)
    // …on a window fitted to the data (CIs 6.8–7.5), whose first and
    // last ticks are the window's edges: the axis says where the chart
    // starts and ends, and never reaches back to zero.
    const ticks = [...(svg?.querySelectorAll('[aria-label="x-axis tick label"] text') ?? [])].map(
      (node) => node.textContent,
    )
    expect(ticks[0]).toBe('6.00')
    expect(ticks[ticks.length - 1]).toBe('7.75')
    expect(ticks).not.toContain('0')
    // Marks wear tokens, not hex; the SVG stays out of the a11y tree
    // (the figure + table carry it).
    expect(svg?.innerHTML).toContain('var(--sfi-happiness)')
    expect(svg?.innerHTML).not.toMatch(/#[0-9a-f]{6}/i)
    expect(svg?.getAttribute('aria-hidden')).toBe('true')
  })

  test('shares keep zero-based bars, with every row labelled', () => {
    const shareRows = [
      testRow({
        group: { country_code: 22 },
        stat: 'proportion',
        estimate: 0.61,
        ci_lo: 0.59,
        ci_hi: 0.63,
      }),
      testRow({
        group: { country_code: 1 },
        stat: 'proportion',
        estimate: 0.22,
        ci_lo: 0.2,
        ci_hi: 0.24,
      }),
    ]
    const { container } = render(
      <RankedBar
        rows={shareRows}
        meta={testMeta}
        responseMeta={testResponseMeta({ stat: 'proportion' })}
        variable={attendVariable}
        color="var(--series-1)"
        levelLabel="More than once a week"
      />,
    )
    const svg = container.querySelector('svg')
    const text = svg?.textContent ?? ''
    // Rounded bars render as paths in the "bar" mark group.
    expect(svg?.querySelectorAll('[aria-label="bar"] > *').length).toBe(2) // bars stay bars
    // Each interval: one ink rule at 1.25px with 6px end caps — no
    // surface halo under it (it read as a scratch through the bar).
    // (Clipped marks nest their styled group inside the clip group.)
    const styled = (label: string) =>
      [...(svg?.querySelectorAll(`[aria-label="${label}"] g[stroke]`) ?? [])].map((group) => [
        group.getAttribute('stroke'),
        group.getAttribute('stroke-width'),
        group.getAttribute('fill'),
        group.children.length,
      ])
    expect(styled('rule')).toEqual([['var(--ink)', '1.25', null, 2]])
    expect(styled('dot')).toEqual([
      ['var(--ink)', '1.25', 'none', 2],
      ['var(--ink)', '1.25', 'none', 2],
    ])
    expect(svg?.querySelector('[aria-label="dot"] path')?.getAttribute('d')).toBe('M0,-3L0,3')
    expect(svg?.innerHTML).not.toContain('var(--surface)')
    expect(text).toContain('0%') // and keep their zero baseline
    expect(text).toContain('61.0%')
    expect(text).toContain('22.0%')
    // A keyboard reads them as it reads the dot plots.
    const items = screen.getAllByRole('listitem')
    expect(items.map((item) => item.tabIndex)).toEqual([0, -1])
    act(() => (items[0] as HTMLElement).focus())
    expect(screen.getByRole('tooltip')).toHaveTextContent(/61\.0% answered/)
  })

  test('a keyboard reads the rows one by one: one tab stop, ↑ ↓ Home End, the card on focus (G18)', () => {
    const { container } = render(
      <div role="group" aria-label="chart">
        <RankedBar
          rows={rows}
          meta={metaWithHK}
          responseMeta={testResponseMeta()}
          variable={happyVariable}
          color="var(--sfi-happiness)"
        />
      </div>,
    )
    const chart = screen.getByRole('group', { name: 'chart' })
    const items = within(within(chart).getByRole('list')).getAllByRole('listitem')
    const names = rankEntries(rows, metaWithHK).map((entry) => entry.label)
    // Each row is named with the value it prints, so browse mode hears
    // the numbers (H3); the card stays its description.
    expect(items.map((item) => item.getAttribute('aria-label'))).toEqual([
      `${names[0]}, 7.40`,
      `${names[1]}, 6.90`,
      `${names[2]}, 6.20`,
    ])
    // One tab stop, on the first row.
    const stops = () => items.map((item) => item.tabIndex)
    expect(stops()).toEqual([0, -1, -1])
    const [first, second, last] = items as [HTMLElement, HTMLElement, HTMLElement]
    act(() => first.focus())
    const card = within(chart).getByRole('tooltip')
    expect(card).toHaveTextContent(names[0] as string)
    expect(card).toHaveTextContent('95% CI: [7.30, 7.50]')
    expect(first).toHaveAccessibleDescription(/Mean: 7\.40.*95% CI: \[7\.30, 7\.50\]/)
    // ↓ moves focus and the tab stop to the next row; its card follows.
    fireEvent.keyDown(first, { key: 'ArrowDown' })
    expect(second).toHaveFocus()
    expect(stops()).toEqual([-1, 0, -1])
    expect(within(chart).getByRole('tooltip')).toHaveTextContent(names[1] as string)
    expect(first).not.toHaveAttribute('aria-describedby')
    // End and Home jump; the ends hold.
    fireEvent.keyDown(second, { key: 'End' })
    expect(last).toHaveFocus()
    expect(within(chart).getByRole('tooltip')).toHaveTextContent('CI: none')
    fireEvent.keyDown(last, { key: 'ArrowDown' })
    expect(last).toHaveFocus()
    fireEvent.keyDown(last, { key: 'Home' })
    expect(first).toHaveFocus()
    fireEvent.keyDown(first, { key: 'ArrowUp' })
    expect(first).toHaveFocus()
    // Escape closes the card where it stands (WCAG 1.4.13).
    fireEvent.keyDown(first, { key: 'Escape' })
    expect(within(chart).queryByRole('tooltip')).toBeNull()
    expect(first).toHaveFocus()
    act(() => first.blur())
    expect(within(chart).queryByRole('tooltip')).toBeNull()
    // The one card on the chart: no second one of Plot's (ADR-0034).
    expect(container.querySelector('[aria-label="tip"]')).toBeNull()
  })

  test('a thin row is named "few people", a missing value "no estimate" (H3)', () => {
    render(
      <RankedBar
        rows={[
          testRow({ group: { country_code: 22 }, estimate: 7.4, flagged: true, n: 12 }),
          testRow({ group: { country_code: 1 }, estimate: null, ci_lo: null, ci_hi: null }),
        ]}
        meta={testMeta}
        responseMeta={testResponseMeta()}
        variable={happyVariable}
        color="var(--sfi-happiness)"
      />,
    )
    expect(screen.getAllByRole('listitem').map((item) => item.getAttribute('aria-label'))).toEqual([
      'United States, 7.40, few people',
      'Testland, no estimate',
    ])
    expect(readableRowName('Indonesia', '8.10', false)).toBe('Indonesia, 8.10')
  })

  test('the tab stop starts at a found row, its pinned card steps aside, and a rebuild keeps the reader', async () => {
    const props = {
      meta: metaWithHK,
      responseMeta: testResponseMeta(),
      variable: happyVariable,
      color: 'var(--sfi-happiness)',
      pinnedOf: (row: (typeof rows)[number]) => row.group['country_code'] === 1,
    }
    const { container, rerender } = render(<RankedBar rows={rows} {...props} />)
    const items = () => screen.getAllByRole('listitem')
    expect(items().map((item) => item.tabIndex)).toEqual([-1, 0, -1])
    const pinned = () =>
      container.querySelector('g[aria-description="pinned tip"]') as SVGElement | null
    expect(pinned()?.textContent).toContain('6.90')
    const found = items()[1] as HTMLElement
    act(() => found.focus())
    expect(pinned()?.style.visibility).toBe('hidden')
    fireEvent.keyDown(found, { key: 'ArrowDown' })
    expect(pinned()?.style.visibility).toBe('')
    // A new render rebuilds the chart under the reader: the same row
    // keeps the tab stop and takes focus back, card and all.
    const before = items()[2]
    rerender(<RankedBar rows={[...rows]} {...props} />)
    await act(async () => {})
    expect(items()[2]).not.toBe(before)
    expect(items().map((item) => item.tabIndex)).toEqual([-1, -1, 0])
    expect(items()[2]).toHaveFocus()
    expect(screen.getByRole('tooltip')).toBeInTheDocument()
  })

  test("on a phone a row's card rises over it when under it would run off the screen (H18)", () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    )
    // The chart sits low on an 800 px screen; the card is wider than the
    // room beside any mark, so it goes over or under its row.
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(() => ({ top: 700, width: 300, height: 0 }) as DOMRect)
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(400)
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(80)
    vi.stubGlobal('innerHeight', 800)
    try {
      render(
        <RankedBar
          rows={rows}
          meta={metaWithHK}
          responseMeta={testResponseMeta()}
          variable={happyVariable}
          color="var(--sfi-happiness)"
        />,
      )
      const first = screen.getAllByRole('listitem')[0] as HTMLElement
      act(() => first.focus())
      expect(parseFloat(screen.getByRole('tooltip').style.top)).toBeLessThan(0)
    } finally {
      rect.mockRestore()
      width.mockRestore()
      height.mockRestore()
      vi.unstubAllGlobals()
    }
  })

  test('quantile rows render without whiskers (no CIs yet, per METHODS)', () => {
    const medianRows = [
      testRow({ stat: 'quantile', p: 0.5, ci_lo: null, ci_hi: null, se: null, estimate: 7 }),
    ]
    const { container } = render(
      <RankedBar
        rows={medianRows}
        meta={testMeta}
        responseMeta={testResponseMeta({ stat: 'quantile' })}
        variable={happyVariable}
        color="var(--series-1)"
      />,
    )
    const svg = container.querySelector('svg')
    expect(svg?.querySelectorAll('circle')).toHaveLength(1)
    expect(svg?.textContent).toContain('7.00')
  })
})

describe('RankedBar, the Correlates list (ADR-0018)', () => {
  const correlation = (predictor: string, estimate: number, n = 300) =>
    testRow({
      group: {},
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
  const names: Record<string, string> = {
    A: 'Life evaluation today',
    B: 'Christian teachings important (country religion) and a good deal more besides',
    C: 'Gratitude',
  }
  const list = [correlation('A', 0.76), correlation('B', -0.42), correlation('C', 0.12, 80)]
  const props = {
    rows: list,
    meta: testMeta,
    responseMeta: testResponseMeta({ stat: 'pearson_r' }),
    variable: happyVariable,
    color: 'var(--div-pos-mark)',
    labelOf: (row: (typeof list)[number]) => names[row.predictor ?? ''] ?? '',
    zeroRule: true,
    fixedScale: {
      domain: [-1, 1] as [number, number],
      ticks: [-1, -0.5, 0, 0.5, 1],
      narrowTicks: [-1, 0, 1],
    },
    axisEnds: ['← goes with lower Happiness', 'goes with higher Happiness →'] as [string, string],
    fitLabels: true,
  }

  test('a fixed −1 to 1 window, its ends in words, labels fitted and wrapped, never cut', () => {
    const { container } = render(<RankedBar {...props} />)
    const svg = container.querySelector('svg') as SVGSVGElement
    const ticks = [...svg.querySelectorAll('[aria-label="x-axis tick label"] text')].map(
      (node) => node.textContent,
    )
    // Never fitted: a +0.12 list and a +0.76 list share one window.
    expect(ticks).toEqual(['−1', '−0.5', '0', '0.5', '1'])
    // (Each end holds to half the plot, wrapping rather than meeting.)
    // (A line is a positioned tspan; "higher" and "lower" ride inside
    // their line as styled tspans of their own.)
    const words = [...svg.querySelectorAll('text')].map(
      (node) =>
        [...node.querySelectorAll(':scope > tspan[x]')].map((line) => line.textContent).join(' ') ||
        node.textContent,
    )
    expect(words).toContain('← goes with lower Happiness')
    expect(words).toContain('goes with higher Happiness →')
    const turns = [...svg.querySelectorAll('g[aria-description="axis end"] tspan:not([x])')]
    expect(turns.map((node) => node.textContent)).toEqual(['lower', 'higher'])
    // The long label wraps to two lines; every word is still there.
    const labels = [...svg.querySelectorAll('[aria-label="y-axis tick label"] text')]
    const long = labels.find((node) => node.textContent?.startsWith('Christian'))
    expect(long?.querySelectorAll('tspan').length).toBe(2)
    expect(long?.textContent?.replace(/\s+/g, '')).toBe(names['B']?.replace(/\s+/g, ''))
    // The gutter fits the widest line, capped.
    const gutter = Number(
      svg
        .querySelector('[aria-label="x-axis tick"] path')
        ?.getAttribute('transform')
        ?.match(/translate\(([\d.]+)/)?.[1] ?? 0,
    )
    expect(gutter).toBeLessThanOrEqual(LABEL_CAP + 1)
  })

  test('word wrapping keeps whole words and holds the rest on the last line', () => {
    const measure = (text: string) => text.length * 10
    expect(wrapLabel('Importance: religious or spiritual life', 250, measure)).toEqual([
      'Importance: religious or',
      'spiritual life',
    ])
    expect(wrapLabel('Gratitude', 200, measure)).toEqual(['Gratitude'])
    expect(wrapLabel('a b c d e f g h', 30, measure, 2)).toEqual(['a b', 'c d e f g h'])
  })

  test('rows are buttons: select opens, focus shows the tooltip, the pointer tip steps aside', () => {
    const selected: string[] = []
    const { container } = render(
      <div role="group" aria-label="chart">
        <RankedBar
          {...props}
          tipOf={(row, label) => `${row.estimate} · ${label}`}
          onSelectRow={(row) => selected.push(row.predictor ?? '')}
          rowName={(_row, label) => `${label}: compare`}
        />
      </div>,
    )
    const chart = screen.getByRole('group', { name: 'chart' })
    const buttons = within(chart).getAllByRole('button')
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Life evaluation today: compare',
      `${names['B']}: compare`,
      'Gratitude: compare',
    ])
    fireEvent.click(buttons[1] as HTMLElement)
    expect(selected).toEqual(['B'])
    fireEvent.focus(buttons[0] as HTMLElement)
    const card = within(chart).getByRole('tooltip')
    expect(card).toHaveTextContent('0.76 · Life evaluation today')
    // Beside its mark, to the right and level with its row — not over
    // the rows above (F22).
    const dot = container.querySelector('[aria-label="dot"] circle') as SVGCircleElement
    expect(parseFloat(card.style.left)).toBeGreaterThan(Number(dot.getAttribute('cx')))
    expect(parseFloat(card.style.top)).toBeGreaterThanOrEqual(
      parseFloat((buttons[0] as HTMLElement).style.top),
    )
    fireEvent.blur(buttons[0] as HTMLElement)
    expect(within(chart).queryByRole('tooltip')).toBeNull()
    // The buttons carry the tip; Plot's pointer tip is not drawn twice.
    expect(container.querySelector('[aria-label="tip"]')).toBeNull()
  })

  test('the row buttons are one tab stop, ↑ ↓ Home End between them (H18)', () => {
    render(
      <div role="group" aria-label="chart">
        <RankedBar {...props} onSelectRow={() => undefined} />
      </div>,
    )
    const buttons = within(screen.getByRole('group', { name: 'chart' })).getAllByRole('button')
    expect(buttons.map((button) => button.tabIndex)).toEqual([0, -1, -1])
    const [first, second, last] = buttons as [HTMLElement, HTMLElement, HTMLElement]
    act(() => first.focus())
    fireEvent.keyDown(first, { key: 'ArrowDown' })
    expect(second).toHaveFocus()
    expect(buttons.map((button) => button.tabIndex)).toEqual([-1, 0, -1])
    fireEvent.keyDown(second, { key: 'End' })
    expect(last).toHaveFocus()
    fireEvent.keyDown(last, { key: 'Home' })
    expect(first).toHaveFocus()
    fireEvent.keyDown(first, { key: 'ArrowUp' })
    expect(first).toHaveFocus()
  })

  test('on a phone each label sits on its own line over a full-width dot track, three ticks', () => {
    // A 358px column: stub the observer and the host's width (jsdom has no layout).
    const notify: (() => void)[] = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          notify.push(callback)
        }
        observe() {}
        disconnect() {}
      },
    )
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(() => ({ width: 358 }) as DOMRect)
    // Laid out, the chart measures text on a canvas jsdom does not have.
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    try {
      const { container } = render(<RankedBar {...props} stackOnNarrow labelFontSize={12} />)
      const svg = container.querySelector('svg') as SVGSVGElement
      expect(svg.getAttribute('width')).toBe('358')
      const ticks = [...svg.querySelectorAll('[aria-label="x-axis tick label"] text')].map(
        (node) => node.textContent,
      )
      expect(ticks).toEqual(['−1', '0', '1'])
      // No y axis: the labels are text lines of their own, left-aligned,
      // and each value sits at the right end.
      expect(svg.querySelector('[aria-label="y-axis tick label"]')).toBeNull()
      expect(svg.textContent).toContain('Life evaluation today')
      expect(svg.textContent).toContain('+0.76')
      const starts = [...svg.querySelectorAll('[aria-label="text"] text')].filter((node) =>
        node.textContent?.startsWith('Life evaluation'),
      )
      expect(
        starts[0]?.getAttribute('text-anchor') ??
          starts[0]?.parentElement?.getAttribute('text-anchor'),
      ).toBe('start')
    } finally {
      canvas.mockRestore()
      rect.mockRestore()
      vi.unstubAllGlobals()
    }
  })
})

describe('Histogram', () => {
  test('renders every bin, small ones included, on a y-domain fitted to the tallest bin', () => {
    const bins = Array.from({ length: 11 }, (_, level) =>
      testRow({
        group: { country_code: 1 },
        stat: 'distribution',
        level,
        estimate: 0.005 + level * 0.002,
        ci_lo: 0.003 + level * 0.002,
        ci_hi: 0.008 + level * 0.002,
        n: level === 4 ? 12 : 220,
      }),
    )
    const { container } = render(
      <Histogram
        rows={bins}
        meta={testMeta}
        responseMeta={testResponseMeta({ stat: 'distribution' })}
        variable={happyVariable}
        color="var(--series-1)"
      />,
    )
    const svg = container.querySelector('svg')
    expect(svg?.textContent).toContain('Share of people (%)')
    expect(svg?.textContent).toContain('Answer (0–10)')
    // Eleven bars, the 12-person bin drawn like any other (ADR-0011).
    expect(svg?.querySelectorAll('[aria-label="bar"] > *').length).toBe(11)
    expect(svg?.innerHTML).toContain('var(--series-1)')
    expect(container.textContent).not.toMatch(/withheld|hatched/)
    // The y-domain fits the tallest bin (max CI 2.8%), keeps its zero
    // baseline, and labels both edges — no 10% floor (F1).
    const ticks = [...(svg?.querySelectorAll('[aria-label="y-axis tick label"] text') ?? [])].map(
      (node) => node.textContent,
    )
    expect(ticks).toContain('0%')
    expect(ticks).not.toContain('10%')
  })

  test('a derived score is binned by the server: ten bins, labelled from its value labels', () => {
    const bins = Array.from({ length: 10 }, (_, level) =>
      testRow({
        group: { country_code: 1 },
        stat: 'distribution',
        level,
        estimate: 0.1,
        ci_lo: 0.08,
        ci_hi: 0.12,
        n: 100,
      }),
    )
    const labels = Array.from({ length: 10 }, (_, level) => `${level}–${level + 1}`)
    const { container } = render(
      <Histogram
        rows={bins}
        meta={testMeta}
        responseMeta={testResponseMeta({ stat: 'distribution', outcome: 'sfi' })}
        variable={sfiVariable}
        color="var(--series-1)"
        levels={bins.map((row) => row.level as number)}
        levelLabel={(level) => labels[level] ?? String(level)}
        xLabel="Score (0–10), 1-point bins"
      />,
    )
    const svg = container.querySelector('svg')
    expect(svg?.querySelectorAll('[aria-label="bar"] > *').length).toBe(10)
    expect(svg?.textContent).toContain('Score (0–10), 1-point bins')
    expect(svg?.textContent).toContain('0–1')
    expect(svg?.textContent).toContain('9–10')
  })

  test('bin labels thin out when a facet is too narrow for all of them, so none touch', () => {
    // Three countries at the design width leave ~200 px per facet for
    // ten bins: "8–9" and "9–10" ran together. Every bar stays.
    const bins = [7, 22, 9].flatMap((code) =>
      Array.from({ length: 10 }, (_, level) =>
        testRow({
          group: { country_code: code },
          stat: 'distribution',
          level,
          estimate: 0.1,
          ci_lo: 0.08,
          ci_hi: 0.12,
          n: 100,
        }),
      ),
    )
    const meta = {
      ...testMeta,
      countries: [
        ...testMeta.countries,
        { code: 7, name: 'Indonesia', iso3: 'IDN' },
        { code: 9, name: 'Japan', iso3: 'JPN' },
      ],
    }
    const label = (level: number) => `${level}–${level + 1}`
    const { container } = render(
      <Histogram
        rows={bins}
        meta={meta}
        responseMeta={testResponseMeta({ stat: 'distribution', outcome: 'sfi' })}
        variable={sfiVariable}
        color="var(--series-1)"
        levels={Array.from({ length: 10 }, (_, level) => level)}
        levelLabel={label}
      />,
    )
    const svg = container.querySelector('svg')
    expect(svg?.querySelectorAll('[aria-label="bar"] :is(rect, path)').length).toBe(30)
    const ticks = [...(svg?.querySelectorAll('[aria-label="x-axis tick label"] text') ?? [])].map(
      (node) => node.textContent,
    )
    // Every other bin is labelled, in each of the three facets.
    expect(ticks).toEqual([...Array(3)].flatMap(() => ['0–1', '2–3', '4–5', '6–7', '8–9']))
    // The rule itself: every bin when the widest label fits its bin; the
    // signed change buckets keep zero labelled whatever the stride.
    const levels = Array.from({ length: 10 }, (_, level) => level)
    expect(thinnedTicks(levels, label, 360)).toEqual(levels)
    expect(thinnedTicks(levels, label, 200)).toEqual([0, 2, 4, 6, 8])
    expect(thinnedTicks(levels, label, 100)).toEqual([0, 4, 8])
    const signed = Array.from({ length: 21 }, (_, index) => index - 10)
    const thinned = thinnedTicks(signed, (level) => (level > 0 ? `+${level}` : String(level)), 360)
    expect(thinned).toContain(0)
    expect(thinned).toEqual(signed.filter((level) => level % 2 === 0))
  })
})

describe('figure copy', () => {
  test('a subtitle starts with a capital letter, whatever clause leads', () => {
    expect(capitalize('share answering “Weekly” · 2023')).toBe('Share answering “Weekly” · 2023')
    expect(capitalize('Mean score')).toBe('Mean score')
    expect(capitalize('')).toBe('')
  })
})

describe('StackedShares (ADR-0025)', () => {
  const answers = [
    { value: 1, label: 'A lot' },
    { value: 2, label: 'Some' },
    { value: 3, label: 'Not very much' },
    { value: 4, label: 'Not at all' },
  ]

  test('shades spread over the ramp, deepest at the answer that is most of the name', () => {
    const ascending = answerShades(answers, 'ascending')
    expect([...ascending.values()]).toEqual([
      'var(--seq-100)',
      'var(--seq-400)',
      'var(--seq-600)',
      'var(--seq-900)',
    ])
    const descending = answerShades(answers, 'descending')
    expect(descending.get(1)).toBe('var(--seq-900)')
    expect(descending.get(4)).toBe('var(--seq-100)')
    // Yes / no: the two ends.
    expect([...answerShades(answers.slice(0, 2), 'ascending').values()]).toEqual([
      'var(--seq-100)',
      'var(--seq-900)',
    ])
    expect(MAX_ANSWERS).toBe(9)
  })

  test('a 100% bar per country, a segment per answer, the key in the codebook order', () => {
    const rows = [1, 22].flatMap((code) =>
      answers.map((answer) =>
        testRow({
          group: { country_code: code },
          stat: 'proportion',
          level: answer.value,
          estimate: 0.25,
        }),
      ),
    )
    const { container } = render(
      <StackedShares
        rows={rows}
        meta={testMeta}
        answers={answers}
        polarity="ascending"
        countryOrder={['Testland', 'United States']}
        sortedBy={1}
      />,
    )
    const svg = container.querySelector('svg') as SVGSVGElement
    expect(svg.querySelectorAll('g[aria-label="bar"] rect')).toHaveLength(8)
    expect(svg.innerHTML).toContain('var(--seq-900)')
    expect(svg.innerHTML).not.toMatch(/#[0-9a-f]{6}/i)
    const key = screen.getByRole('list', { name: 'Answers' })
    expect(
      within(key)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(answers.map((answer) => answer.label))
    expect(within(key).getByText('A lot').closest('li')).toHaveAttribute('data-sorted')
  })
})

describe('hover cards (ADR-0022)', () => {
  test('every card uses the 13px token size, room between lines, and the rule token as its stroke', () => {
    expect(TIP_OPTIONS.fontSize).toBe(13)
    expect(TIP_OPTIONS.lineHeight).toBeGreaterThan(1)
    expect(TIP_OPTIONS.stroke).toBe('var(--grid)')
    expect(TIP_OPTIONS.fontFamily).toContain('system-ui')
    // The card sits to the right of its mark whenever it fits (F22).
    expect(TIP_OPTIONS.preferredAnchor).toBe('left')
  })

  test('heading first, then the value said as what it is, its CI, and its sample size', () => {
    const row = testRow({ estimate: 7.71, ci_lo: 7.66, ci_hi: 7.76, n: 1204 })
    expect(tipText(row, 'Philippines', { range: { min: 0, max: 10 } })).toBe(
      'Philippines\nMean: 7.71 on a 0–10 scale\n95% CI: [7.66, 7.76]\nBased on 1,204 people',
    )
    // A line under the heading places the mark.
    expect(tipText(row, 'Indonesia', { detail: 'Age band: 30–39' }).split('\n')).toEqual([
      'Indonesia',
      'Age band: 30–39',
      'Mean: 7.71',
      '95% CI: [7.66, 7.76]',
      'Based on 1,204 people',
    ])
    // Never "average", never a "likely range".
    expect(tipText(row, 'Philippines')).not.toMatch(/average|likely range/i)
  })

  test('each statistic in words, its count said for what it counts', () => {
    const share = testRow({ stat: 'proportion', estimate: 0.45, ci_lo: 0.43, ci_hi: 0.47, n: 312 })
    expect(valueLine(share, { answer: 'Yes' })).toBe('45.0% answered “Yes”')
    expect(valueLine(share)).toBe('45.0% of people')
    expect(ciLine(share)).toBe('95% CI: [43.0%, 47.0%]')
    // A share's n counts the people who gave its answer, not everyone asked.
    expect(sizeLine(share)).toBe('312 people in the sample gave this answer')
    const bin = testRow({ stat: 'distribution', estimate: 0.23, n: 1 })
    expect(valueLine(bin, { answer: '7' })).toBe('23.0% answered 7')
    expect(valueLine(bin, { answer: '7–8', score: true })).toBe('23.0% scored 7–8')
    expect(sizeLine(bin)).toBe('1 person in the sample gave this answer')
    expect(answered('Agree')).toBe('answered “Agree”')
    const median = testRow({ stat: 'quantile', estimate: 8, ci_lo: null, ci_hi: null, n: 900 })
    expect(valueLine(median, { range: { min: 0, max: 10 } })).toBe('Median: 8.00 on a 0–10 scale')
    expect(sizeLine(median)).toBe('Based on 900 people')
    // A statistic shipped without an interval gets no CI line; a missing
    // one otherwise says why.
    expect(ciLine({ ...median, ci_method: 'none' })).toBeUndefined()
    expect(ciLine(median)).toBe('95% CI: none (one sampling unit only)')
    const change = testRow({ stat: 'change', estimate: 0.05, ci_lo: 0.03, ci_hi: 0.07, n: 1500 })
    expect(valueLine(change)).toBe('Mean change: +0.05')
    expect(ciLine(change)).toBe('95% CI: [+0.03, +0.07]')
    expect(sizeLine(change)).toBe('Based on 1,500 people who answered both times')
    const shareChange = testRow({
      stat: 'change_share',
      estimate: 0.032,
      ci_lo: 0.01,
      ci_hi: 0.054,
    })
    expect(valueLine(shareChange)).toBe('Change in share: +3.2 percentage points')
    expect(ciLine(shareChange)).toBe('95% CI: [+1.0, +5.4]')
    const moved = testRow({ stat: 'change_distribution', estimate: 0.2, n: 40 })
    expect(valueLine(moved, { answer: '+2' })).toBe('20.0% changed their answer by +2')
    expect(valueLine(moved, { answer: '0' })).toBe('20.0% gave the same answer both times')
    expect(sizeLine(moved)).toBe('40 people in the sample answered this way')
    const transition = testRow({ stat: 'transition', estimate: 0.3, n: 12 })
    expect(sizeLine(transition)).toBe('12 people in the sample made this move')
    const correlation = testRow({ stat: 'pearson_r', estimate: 0.25, n: 2310 })
    expect(valueLine(correlation)).toBe('Correlation: +0.25')
    expect(sizeLine(correlation)).toBe('Based on 2,310 people who answered both')
    // No estimate: no CI, no count.
    const none = testRow({ estimate: null })
    expect(tipText(none, 'Ohio')).toBe('Ohio\nNo estimate')
    expect(people(1)).toBe('1 person')
  })

  test('an HTML card sets its heading apart, one line per line', () => {
    render(
      <div role="tooltip">
        <TipCardText text={'Kenya\nMean: 7.28\n95% CI: [7.13, 7.42]'} />
      </div>,
    )
    const lines = [...screen.getByRole('tooltip').children]
    expect(lines.map((line) => line.textContent)).toEqual([
      'Kenya',
      'Mean: 7.28',
      '95% CI: [7.13, 7.42]',
    ])
    const box = document.createElement('div')
    fillTipCard(box, 'Kenya\nMean: 7.28')
    expect([...box.children].map((line) => line.textContent)).toEqual(['Kenya', 'Mean: 7.28'])
    expect(box.firstElementChild?.className).toBe(lines[0]?.className)
  })
})

describe('SmallMultiples', () => {
  const cellRows = [1, 22].flatMap((code) =>
    [1, 2].map((gender) =>
      testRow({
        group: { country_code: code, gender },
        estimate: code === 22 ? 7 + gender * 0.2 : 6 + gender * 0.1,
        ci_lo: 5.9,
        ci_hi: 7.5,
        n: code === 1 && gender === 2 ? 22 : 400,
      }),
    ),
  )

  test('facet order follows the sort rule: by value or by gap, never by name', () => {
    expect(facetOrder(cellRows, testMeta, 'country_code', 'estimate')).toEqual([
      'United States',
      'Testland',
    ])
    expect(facetOrder(cellRows, testMeta, 'country_code', 'estimate', 'asc')).toEqual([
      'Testland',
      'United States',
    ])
    expect(facetOrder(cellRows, testMeta, 'country_code', 'gap')).toHaveLength(2)
  })

  test('renders one panel per country with served level labels', () => {
    const { container } = render(
      <SmallMultiples
        rows={cellRows}
        meta={testMeta}
        responseMeta={testResponseMeta({ by: ['country_code', 'gender'] })}
        variable={happyVariable}
        color="var(--series-1)"
        levelColumn="gender"
        levelDomain={['Male', 'Female']}
        sort="estimate"
      />,
    )
    const svg = container.querySelector('svg')
    const text = svg?.textContent ?? ''
    expect(text).toContain('United States')
    expect(text).toContain('Male')
    expect(text).toContain('Female')
    // The 22-person cell renders a dot like every other (ADR-0011).
    expect(svg?.querySelectorAll('circle')).toHaveLength(4)
    expect(text).not.toContain('withheld')
  })

  test('one shared, data-fitted window; its ticks repeat inside every panel', () => {
    const { container } = render(
      <SmallMultiples
        rows={cellRows}
        meta={testMeta}
        responseMeta={testResponseMeta({ by: ['country_code', 'gender'] })}
        variable={happyVariable}
        color="var(--series-1)"
        levelColumn="gender"
        levelDomain={['Male', 'Female']}
        sort="estimate"
      />,
    )
    const svg = container.querySelector('svg')
    // The shared window states its edges (data spans 5.9–7.5)…
    const ticks = [
      ...new Set(
        [...(svg?.querySelectorAll('[aria-description="panel tick label"] text') ?? [])].map(
          (node) => Number(node.textContent),
        ),
      ),
    ].sort((a, b) => a - b)
    expect(ticks[0]).toBe(5.5)
    expect(ticks[ticks.length - 1]).toBe(8)
    expect(ticks).not.toContain(0)
    // …and each of the two panels carries its own copy of the ticks, so
    // no panel is read against an axis a page away; there is none on top.
    const inPanelTicks = [...(svg?.querySelectorAll('text') ?? [])].filter(
      (node) => node.textContent === '6.0',
    )
    expect(inPanelTicks).toHaveLength(2)
    expect(svg?.querySelector('[aria-label="x-axis tick label"]')).toBeNull()
  })

  test("each panel's title is its country, top-left in ink over its rows — not at the right edge", () => {
    const { container } = render(
      <SmallMultiples
        rows={cellRows}
        meta={testMeta}
        responseMeta={testResponseMeta({ by: ['country_code', 'gender'] })}
        variable={happyVariable}
        color="var(--series-1)"
        levelColumn="gender"
        levelDomain={['Male', 'Female']}
        sort="estimate"
      />,
    )
    const svg = container.querySelector('svg') as SVGSVGElement
    expect(svg.querySelector('[aria-label="fy-axis tick label"]')).toBeNull()
    const titles = [...svg.querySelectorAll('[aria-description="panel title"] text')]
    expect(titles.map((node) => node.textContent)).toEqual(['United States', 'Testland'])
    const style = titles[0]?.parentElement
    expect(style?.getAttribute('fill')).toBe('var(--ink)')
    expect(style?.getAttribute('font-size')).toBe('13.5')
    expect(style?.getAttribute('font-weight')).toBe('600')
    expect(style?.getAttribute('text-anchor')).toBe('start')
    // At the chart's left edge, where the row labels start…
    for (const title of titles) expect(absoluteX(title)).toBeLessThan(8)
    // …and above its own panel's frame and first row label. (An unfaceted
    // plot's frame is the rect itself; a faceted one's, a group's rects.)
    const frames = [
      ...svg.querySelectorAll('[aria-label="frame"] rect, rect[aria-label="frame"]'),
    ].map((rect) => absoluteY(rect) + Number(rect.getAttribute('y')))
    const rowLabels = [...svg.querySelectorAll('[aria-label="y-axis tick label"] text')]
      .filter((node) => node.textContent === 'Male')
      .map(absoluteY)
    titles.forEach((title, index) => {
      const top = absoluteY(title)
      expect(top).toBeLessThan(frames[index] as number)
      expect(top).toBeLessThan(rowLabels[index] as number)
      if (index > 0) expect(top).toBeGreaterThan(frames[index - 1] as number)
    })
  })
})

describe('column labels and the top axis', () => {
  const ageBands = testMeta.breakdown_labels['age_band']?.levels ?? []
  const gridRows = [1, 22].flatMap((code) =>
    ageBands.flatMap((band) =>
      [1, 2].map((gender) =>
        testRow({
          group: { country_code: code, age_band: band.value, gender },
          estimate: 6 + gender * 0.2 + Number(band.value) * 0.1,
          ci_lo: 5.9,
          ci_hi: 7.5,
        }),
      ),
    ),
  )

  test("each facet of a grid names its column, under its country's title", () => {
    const { container } = render(
      <SmallMultiples
        rows={gridRows}
        meta={testMeta}
        responseMeta={testResponseMeta({ by: ['country_code', 'age_band', 'gender'] })}
        variable={happyVariable}
        color="var(--series-1)"
        levelColumn="age_band"
        levelDomain={ageBands.map((band) => band.label)}
        seriesColumn="gender"
        seriesDomain={['Male', 'Female']}
        sort="estimate"
      />,
    )
    const svg = container.querySelector('svg') as SVGSVGElement
    expect(svg.querySelector('[aria-label="fx-axis tick label"]')).toBeNull()
    const heads = [...svg.querySelectorAll('[aria-description="column label"] text')]
    expect(heads.map((node) => node.textContent).sort()).toEqual([
      'Female',
      'Female',
      'Male',
      'Male',
    ])
    // One title per country, on its first facet; each column label sits
    // under its country's title and over its own frame.
    const titles = [...svg.querySelectorAll('[aria-description="panel title"] text')]
    expect(titles).toHaveLength(2)
    const frameTops = [...svg.querySelectorAll('[aria-label="frame"] rect')].map(
      (rect) => absoluteY(rect) + Number(rect.getAttribute('y')),
    )
    for (const head of heads) {
      const y = absoluteY(head)
      const title = Math.max(...titles.map(absoluteY).filter((top) => top <= y))
      expect(y).toBeGreaterThan(title + 12)
      expect(frameTops.some((top) => top > y && top - y < 20)).toBe(true)
    }
  })

  // Eight 0–10 facets, as "gender, then by age band" draws them (F15):
  // side by side in the page column at a 1280 px window (896 px), three
  // to a row at a 390 px phone (358 px).
  const eightBands = Array.from({ length: 8 }, (_, index) => ({
    value: String(index + 1),
    label: `Band ${index + 1}`,
  }))
  const eightMeta = {
    ...testMeta,
    breakdown_labels: {
      ...testMeta.breakdown_labels,
      age_band: { display_name: 'Age band', levels: eightBands },
    },
  }
  const wideRows = [1, 22].flatMap((code) =>
    eightBands.flatMap((band) =>
      [1, 2].map((gender) =>
        testRow({
          group: { country_code: code, age_band: band.value, gender },
          estimate: 5,
          ci_lo: 0.2,
          ci_hi: 9.8,
        }),
      ),
    ),
  )
  test.each([
    [896, '1280'],
    [358, '390'],
  ])('at %i px (a %s px window) no tick label touches its neighbour', (available) => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    )
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(() => ({ width: available }) as DOMRect)
    try {
      const { container } = render(
        <SmallMultiples
          rows={wideRows}
          meta={eightMeta}
          responseMeta={testResponseMeta({ by: ['country_code', 'gender', 'age_band'] })}
          variable={happyVariable}
          color="var(--series-1)"
          levelColumn="gender"
          levelDomain={['Male', 'Female']}
          seriesColumn="age_band"
          seriesDomain={eightBands.map((band) => band.label)}
          sort="estimate"
        />,
      )
      const svg = container.querySelector('svg') as SVGSVGElement
      expect(svg.getAttribute('width')).toBe(String(available))
      expectTickLabelsApart(svg)
      // Sixteen facets — two countries by eight bands — and no empty ones
      // where a wrapped row runs short.
      expect(svg.querySelectorAll('[aria-label="frame"] rect')).toHaveLength(16)
      // The window's two ends are labelled in every facet, turned inward.
      const ends = [...svg.querySelectorAll('[aria-description="panel tick label"] text')]
      expect(ends.filter((node) => node.textContent === '0')).toHaveLength(16)
      expect(ends.filter((node) => node.textContent === '10')).toHaveLength(16)
      // Facets of a row stand at least 16 px apart.
      const lefts = [
        ...new Set(
          [...svg.querySelectorAll('[aria-label="frame"] rect')].map((frame) =>
            Math.round(absoluteX(frame) + Number(frame.getAttribute('x'))),
          ),
        ),
      ].sort((a, b) => a - b)
      const width = Number(svg.querySelector('[aria-label="frame"] rect')?.getAttribute('width'))
      lefts.slice(1).forEach((left, index) => {
        expect(left - ((lefts[index] as number) + width)).toBeGreaterThanOrEqual(15)
      })
    } finally {
      rect.mockRestore()
      vi.unstubAllGlobals()
    }
  })
})

describe('panelTicks', () => {
  const label = (tick: number) => String(tick)
  test('keeps every tick when the facet is wide, its ends always', () => {
    expect(panelTicks([0, 2, 4, 6, 8, 10], [0, 10], label, 400)).toEqual([0, 2, 4, 6, 8, 10])
  })
  test('thins the inner ticks when the facet is narrow, never the ends', () => {
    const kept = panelTicks([0, 2, 4, 6, 8, 10], [0, 10], label, 80)
    expect(kept[0]).toBe(0)
    expect(kept[kept.length - 1]).toBe(10)
    expect(kept.length).toBeLessThan(6)
  })
})

describe('spoken summaries (H1, H2)', () => {
  const cells = [
    testRow({ group: { country_code: 1, outcome: 'A' }, estimate: 9.5 }),
    testRow({ group: { country_code: 22, outcome: 'B' }, estimate: 5.2 }),
    testRow({ group: { country_code: 22, outcome: 'A' }, estimate: null }),
  ]
  test('a ranked chart names its highest and lowest country with their values', () => {
    expect(summarizeExtremes(rows.slice(0, 2), testMeta, 'Happiness by country.')).toBe(
      'Happiness by country. Highest: United States 7.40; lowest: Testland 6.90.',
    )
    expect(summarizeExtremes([], testMeta, 'Happiness by country.')).toBe(
      'Happiness by country. No estimates to show.',
    )
  })
  test('a grid names its extreme cells by row and column', () => {
    const label = summarizeCells(
      cells,
      (row) => `${String(row.group['country_code'])}, item ${String(row.group['outcome'])}`,
      'A matrix.',
    )
    expect(label).toBe('A matrix. Highest: 1, item A 9.50; lowest: 22, item B 5.20.')
  })
  test('a distribution lists its countries in order with their means, and points to the CSV', () => {
    const means = [
      testRow({ group: { country_code: 1 }, estimate: 7.99 }),
      testRow({ group: { country_code: 22 }, estimate: 7.5 }),
    ]
    const label = summarizeDistribution('Happiness.', ['Testland', 'United States'], means)
    expect(label).toBe(
      `Happiness. How people in Testland and United States answered — means 7.99 and 7.50. ${CSV_SENTENCE}`,
    )
    // Means not loaded yet: the countries alone, never "No estimates".
    expect(summarizeDistribution('Happiness.', ['Testland'], [undefined])).toBe(
      `Happiness. How people in Testland answered. ${CSV_SENTENCE}`,
    )
    expect(listWords(['a', 'b', 'c'])).toBe('a, b and c')
  })
})

describe('phone headers that collided (H15)', () => {
  test("Change's label gutter fits its longest name, with a reader's own text spacing", () => {
    const measure = (text: string) => text.length * 7
    const gutter = labelGutter(['Japan', 'United Kingdom'], measure)
    // 14 letters at 7 px, 0.12 em each more, one word gap 0.16 em more.
    expect(gutter).toBe(Math.ceil(14 * 7 + 14 * 0.12 * 13.5 + 0.16 * 13.5 + 12))
    expect(labelGutter(['Peru'], measure)).toBe(76)
  })

  test("a distribution's panel names sit close over their panels, under the axis title", () => {
    const panels = [1, 22].flatMap((code) =>
      [0, 5, 10].map((level) =>
        testRow({ group: { country_code: code }, stat: 'distribution', level, estimate: 0.3 }),
      ),
    )
    const { container } = render(
      <Histogram
        rows={panels}
        meta={testMeta}
        responseMeta={testResponseMeta({ stat: 'distribution' })}
        variable={happyVariable}
        color="var(--series-1)"
      />,
    )
    const svg = container.querySelector('svg') as SVGSVGElement
    const lift = (label: string) =>
      Number(
        /translate\([-\d.]+,\s*([-\d.]+)\)/.exec(
          svg.querySelector(`[aria-label="${label}"]`)?.getAttribute('transform') ?? '',
        )?.[1],
      )
    // The y title's line ends about 15 px above the frame; the panel
    // names (an 11 px line) start below that.
    expect(svg.querySelector('[aria-label="fx-axis tick"]')).toBeNull()
    expect(lift('fx-axis tick label')).toBeGreaterThan(-4)
    expect(lift('y-axis label')).toBeLessThan(-20)
  })
})

test('screen has no leaked chart between tests', () => {
  expect(screen.queryByText('United States')).toBeNull()
})

describe('usePlot', () => {
  /** A chart whose build records the width it was given and draws an
   * SVG that wide — the contract every Plot chart follows. */
  function Probe({ builds }: { builds: (number | null)[] }) {
    const container = usePlot((available) => {
      builds.push(available)
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      svg.setAttribute('width', String(chartWidth(660, available)))
      return svg
    }, [])
    return <div ref={container} data-testid="host" />
  }

  test("a chart rebuilds at its column's new width, growing as well as shrinking (review M5)", () => {
    // jsdom has no layout and no ResizeObserver: the host's width is
    // faked, and the observer hands its callback to the test.
    let width = 707
    const notify: (() => void)[] = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          notify.push(callback)
        }
        observe() {}
        disconnect() {}
      },
    )
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(() => ({ width }) as DOMRect)
    try {
      const builds: (number | null)[] = []
      render(<Probe builds={builds} />)
      const drawn = () => screen.getByTestId('host').querySelector('svg')?.getAttribute('width')
      expect(drawn()).toBe('707') // 768px window, 30.7px padding a side
      const resize = (next: number) => {
        width = next
        act(() => notify.forEach((callback) => callback()))
      }
      resize(896) // → 1100px: the column grows
      expect(drawn()).toBe('896')
      resize(644) // → 700px
      expect(drawn()).toBe('644')
      resize(896) // and back up
      expect(drawn()).toBe('896')
      expect(builds.slice(-4)).toEqual([707, 896, 644, 896])
    } finally {
      rect.mockRestore()
      vi.unstubAllGlobals()
    }
  })
})

describe('the cross-tab gives every text its own lines (ADR-0020)', () => {
  // The estimate the charts measure with before layout (bold runs wider).
  const measurer: Measurer = (size, weight) => textMeasurer(size, false, weight)
  // The catalog's longest short name, as both titles and the caption.
  const longest = 'Chinese folk teachings important (country religion)'
  const ends = '0 = Not at all important, 10 = Very important'
  const zeroToTen = Array.from({ length: 11 }, (_, index) => ({ label: String(index) }))
  const narrowGutters = {
    '0–10 rows': zeroToTen,
    'yes/no rows': [{ label: 'Yes' }, { label: 'No' }],
  }
  // The widest share labels a cell or a bar can wear.
  const cellTexts = ['100%', '65%*', '<1%*', '8%']
  const layoutAt = (width: number, rows: { label: string }[]) =>
    crossTabLayout({
      width,
      columns: zeroToTen,
      rows,
      xTitle: `${longest} · ${ends}`,
      yTitle: `${longest} · ${ends}`,
      barCaption: `Share of people who gave each answer to ${longest}`,
      cellTexts,
      barTexts: cellTexts,
      measurer,
    })

  for (const [name, rows] of Object.entries(narrowGutters)) {
    for (const width of [300, 390, 519, 520, 660, 896]) {
      test(`${name} at ${width}px: every line fits its box, the caption clears the bars`, () => {
        const layout = layoutAt(width, rows)
        const { caption, title, rowLabels, ticks, xTitle } = layout
        const bold = new Set([title, xTitle])
        for (const text of [caption, title, ...rowLabels, ...ticks, xTitle]) {
          const measure = measurer(text.fontSize, bold.has(text) ? 600 : 400)
          for (const line of text.lines) expect(measure(line)).toBeLessThanOrEqual(text.width)
          expect(text.left).toBeGreaterThanOrEqual(0)
          expect(text.left + text.width).toBeLessThanOrEqual(width)
        }
        // The caption and the rows' title start at the chart's left edge
        // and may span it; the gutter holds the row labels alone.
        for (const text of [caption, title]) {
          expect(text.left).toBe(4)
          expect(text.width).toBe(width - 8)
        }
        // The caption ends above the tallest bar's value label (11px,
        // 4px over the bar), so it never meets a bar or its label.
        const captionBottom = caption.top + caption.lines.length * LINE
        expect(captionBottom + BAR_LABEL_ROOM).toBeLessThanOrEqual(layout.barTop)
        expect(captionBottom).toBeLessThanOrEqual(layout.barTop - 4 - 13)
        // Then the bars, the rows' title, the grid, the ticks, the x title.
        expect(title.top).toBeGreaterThan(layout.barBase)
        const titleBottom = title.top + title.lines.length * LINE
        const firstRow = layout.stacked ? (rowLabels[0]?.top ?? 0) : (layout.rowTops[0] ?? 0)
        expect(titleBottom).toBeLessThanOrEqual(firstRow)
        const gridBottom = (layout.rowTops[layout.rowTops.length - 1] ?? 0) + layout.cellHeight
        for (const tick of ticks) expect(tick.top).toBeGreaterThan(gridBottom)
        const ticksBottom = Math.max(...ticks.map((tick) => tick.top + tick.lines.length * 13))
        expect(xTitle.top).toBeGreaterThanOrEqual(ticksBottom)
        expect(xTitle.top + xTitle.lines.length * LINE).toBeLessThanOrEqual(layout.height)
        // Row labels keep to their own rows — on a phone, nearer their own
        // row than the one before (review M9).
        rowLabels.forEach((label, index) => {
          const top = layout.rowTops[index] ?? 0
          const bottom = label.top + label.lines.length * LINE
          if (layout.stacked && index > 0) {
            const before = (layout.rowTops[index - 1] ?? 0) + layout.cellHeight
            expect(label.top - before).toBeGreaterThan(top - bottom)
          }
          if (layout.stacked) expect(bottom).toBeLessThanOrEqual(top)
          else {
            expect(label.top).toBeGreaterThanOrEqual(top)
            expect(bottom).toBeLessThanOrEqual(top + layout.cellHeight)
          }
        })
        // Every share fits its cell, inside a flagged cell's outline, and
        // every bar's label its column — as drawn: a column under 44px
        // leaves the "%" to the key (the asterisk stays).
        expect(layout.percent).toBe(layout.columnWidth >= 44)
        const inCell = measurer(layout.cellFontSize)
        const onBar = measurer(layout.barFontSize)
        const drawn = cellTexts.map((text) => (layout.percent ? text : text.replace('%', '')))
        for (const text of drawn) {
          expect(inCell(text)).toBeLessThanOrEqual(layout.columnWidth - 2 * layout.flagInset - 2)
          expect(onBar(text)).toBeLessThanOrEqual(layout.columnWidth - 2)
        }
        expect(layout.cellFontSize).toBeGreaterThanOrEqual(9)
        // Nothing is cut: every word of every title is still there.
        expect(caption.lines.join(' ')).toBe(`Share of people who gave each answer to ${longest}`)
        expect(xTitle.lines.join(' ')).toBe(`${longest} · ${ends}`)
      })
    }
  }

  test('a desktop gutter is fitted to the row labels alone; long labels make taller rows', () => {
    expect(layoutAt(660, zeroToTen).marginLeft).toBeLessThan(40)
    const worded = layoutAt(660, [
      { label: 'Living comfortably on present income' },
      { label: 'Finding it very difficult on present income and a good deal more besides' },
    ])
    expect(worded.marginLeft).toBeLessThanOrEqual(220)
    expect(Math.max(...worded.rowLabels.map((label) => label.lines.length))).toBeGreaterThan(2)
    expect(worded.cellHeight).toBeGreaterThan(32)
  })

  test('the drawing follows the layout: the caption over the bars, the x title bold in ink', () => {
    const columns = zeroToTen.map((column, index) => ({
      key: column.label,
      label: column.label,
      share: index === 7 ? 0.3 : 0.07,
      flagged: false,
      tip: '',
    }))
    const { container } = render(
      <CrossTab
        columns={columns}
        rows={[
          { key: '1', label: 'Yes' },
          { key: '0', label: 'No' },
        ]}
        cells={[]}
        xTitle={`${longest} · ${ends}`}
        yTitle={`${longest} · ${ends}`}
        barCaption={`Share of people who gave each answer to ${longest}`}
      />,
    )
    const svg = container.querySelector('svg') as SVGSVGElement
    const texts = [...svg.querySelectorAll('text')]
    const captionNode = texts.find((node) => node.textContent?.startsWith('Share of people'))
    const layout = layoutAt(660, [{ label: 'Yes' }, { label: 'No' }])
    // (One line is drawn as the text itself; several as its tspans.)
    const tspans = [...(captionNode?.querySelectorAll('tspan') ?? [])]
    const drawn = tspans.length
      ? tspans.map((line) => line.textContent)
      : [captionNode?.textContent]
    expect(drawn).toEqual(layout.caption.lines)
    // Above every bar.
    const barTops = [...svg.querySelectorAll('rect')]
      .map((rect) => Number(rect.getAttribute('y')))
      .filter((y) => y > 0)
    expect(absoluteY(captionNode as Element)).toBeLessThan(Math.min(...barTops))
    const titles = texts.filter((node) =>
      node.textContent?.replace(/\s+/g, ' ').startsWith(longest),
    )
    expect(titles).toHaveLength(2)
    for (const node of titles) {
      const mark = node.closest('g')
      expect(mark?.getAttribute('font-weight')).toBe('600')
      expect(mark?.getAttribute('fill')).toBe('var(--ink)')
      expect(mark?.getAttribute('font-size')).toBe('12.5')
    }
  })
})
