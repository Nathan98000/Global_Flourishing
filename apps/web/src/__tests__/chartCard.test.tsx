// The one hover card on a chart of rows (ADR-0034): a mouse over a row, a
// tap on it and the keyboard open the same card, and it always fits the
// chart — beside its mark where a side has the room, else over or under it.

import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ChangeDots } from '../charts/ChangeDots'
import { SmallMultiples } from '../charts/SmallMultiples'
import { rowFocus, withReadableRows, type RowGeometry } from '../charts/readableRows'
import { happyVariable, testMeta, testResponseMeta, testRow } from '../test-utils/fixtures'

const CHART = { width: 358, top: 100 }
const CARD = { width: 300, height: 80 }

beforeEach(() => {
  vi.stubGlobal('innerHeight', 800)
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(CHART.width)
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(CARD.width)
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(CARD.height)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: CHART.top,
    width: CHART.width,
  } as DOMRect)
})
afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** Ten rows, 26 px each from 34 px down, their marks at `x`. */
function chart(x: number, place: (index: number) => Partial<RowGeometry> = () => ({})) {
  const rows = Array.from({ length: 10 }, (_, index) => ({
    key: String(index),
    name: `Row ${index}`,
    tip: `Row ${index}\nMean: ${index}`,
    geometry: { top: 34 + index * 26, height: 26, x, ...place(index) },
  }))
  const drawing = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const wrap = withReadableRows(drawing, rows, rowFocus())
  document.body.replaceChildren(wrap)
  return wrap
}
const card = () => screen.queryByRole('tooltip')
/** The screen point of a row's middle. */
const at = (index: number, clientX = 200) => ({
  clientX,
  clientY: CHART.top + 34 + index * 26 + 13,
})
type Point = { clientX: number; clientY: number }
/** A pointer event with its place and kind (jsdom's own drops them). */
const pointer = (
  target: Element,
  type: 'pointerdown' | 'pointermove' | 'pointerleave',
  kind: 'mouse' | 'touch',
  point?: Point,
) => {
  const event = new MouseEvent(type, { bubbles: type !== 'pointerleave', ...point })
  Object.defineProperty(event, 'pointerType', { value: kind })
  fireEvent(target, event)
}
const hover = (target: Element, point: Point) => pointer(target, 'pointermove', 'mouse', point)
const leave = (target: Element) => pointer(target, 'pointerleave', 'mouse')
const tap = (target: Element, point: Point) => {
  pointer(target, 'pointerdown', 'touch', point)
  fireEvent.click(target, point)
}

describe('where the card opens', () => {
  const placed = () => {
    const box = card() as HTMLElement
    return {
      side: box.dataset['side'],
      left: parseFloat(box.style.left),
      top: parseFloat(box.style.top),
      tail: parseFloat(box.style.getPropertyValue('--tail')),
    }
  }

  test('neither side has the room (a phone): over the row, inside the chart, its tail at the mark', () => {
    for (const x of [130, 180, 290]) {
      const wrap = chart(x)
      tap(wrap, at(6))
      const { side, left, top, tail } = placed()
      expect(side).toBe('above')
      expect(left).toBeGreaterThanOrEqual(0)
      expect(left + CARD.width).toBeLessThanOrEqual(CHART.width)
      expect(top + CARD.height).toBeLessThan(34 + 6 * 26)
      expect(left + tail).toBe(x)
    }
  })

  test('under the first row, over it when under runs off the screen; under a row scrolled to the top', () => {
    const wrap = chart(180)
    tap(wrap, at(0))
    expect(placed()).toMatchObject({ side: 'below', top: 64 })
    vi.stubGlobal('innerHeight', 200)
    chart(180)
    tap(document.body.firstElementChild as Element, at(0))
    expect(placed().side).toBe('above')
    // Row 6 at the top of the screen: over it would be out of sight.
    vi.stubGlobal('innerHeight', 800)
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockReturnValue({
      left: 0,
      top: -180,
    } as DOMRect)
    chart(180)
    tap(document.body.firstElementChild as Element, { clientX: 200, clientY: -180 + 34 + 169 })
    expect(card()).toHaveTextContent('Row 6')
    expect(placed().side).toBe('below')
  })

  test('beside the mark, level with its row, on the side with the room', () => {
    vi.mocked(
      Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth')?.get as () => number,
    ).mockReturnValue(120)
    tap(chart(100), at(4))
    expect(placed()).toMatchObject({ side: 'right', left: 110, top: 111, tail: 40 })
    tap(chart(300), at(4))
    expect(placed()).toMatchObject({ side: 'left', left: 170 })
  })

  test('beside a row at the edge of the screen it slides to stay on it, its tail on the row', () => {
    vi.mocked(
      Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth')?.get as () => number,
    ).mockReturnValue(120)
    // Row 6's middle, 203 px down the chart, 20 px over the screen's foot…
    vi.stubGlobal('innerHeight', CHART.top + 203 + 20)
    tap(chart(100), at(6))
    const low = placed()
    expect(CHART.top + low.top + CARD.height).toBeLessThanOrEqual(CHART.top + 203 + 20)
    expect(low.top + low.tail).toBe(203)
    // … then 20 px under its top.
    vi.stubGlobal('innerHeight', 800)
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockReturnValue({
      left: 0,
      top: -183,
    } as DOMRect)
    tap(chart(100), { clientX: 200, clientY: 20 })
    const high = placed()
    expect(-183 + high.top).toBeGreaterThanOrEqual(0)
    expect(high.top + high.tail).toBe(203)
  })
})

describe('what opens it', () => {
  test('a mouse over a row, label and all; it goes when the mouse leaves', () => {
    const wrap = chart(180)
    hover(wrap, at(3, 5))
    expect(card()).toHaveTextContent('Row 3')
    hover(wrap, at(4))
    expect(card()).toHaveTextContent('Row 4')
    // Off the rows (the axis over them), then out of the chart.
    hover(wrap, { clientX: 200, clientY: CHART.top + 5 })
    expect(card()).toBeNull()
    hover(wrap, at(4))
    leave(wrap)
    expect(card()).toBeNull()
  })

  test('a click holds it while the mouse moves, and lets it go', () => {
    const wrap = chart(180)
    hover(wrap, at(3))
    fireEvent.click(wrap, at(3))
    hover(wrap, at(7))
    leave(wrap)
    expect(card()).toHaveTextContent('Row 3')
    fireEvent.click(wrap, at(7))
    expect(card()).toHaveTextContent('Row 7')
    leave(wrap)
    expect(card()).toBeNull()
  })

  test('a tap opens a row, the next moves it, the same again closes it; a scroll opens nothing', () => {
    const wrap = chart(180)
    pointer(wrap, 'pointerdown', 'touch', at(2))
    pointer(wrap, 'pointermove', 'touch', at(5))
    expect(card()).toBeNull()
    tap(wrap, at(2))
    expect(card()).toHaveTextContent('Row 2')
    tap(wrap, at(5))
    expect(card()).toHaveTextContent('Row 5')
    tap(wrap, at(5))
    expect(card()).toBeNull()
  })

  test('off the rows, the card goes back to the one a keyboard is on', () => {
    const wrap = chart(180)
    const first = screen.getAllByRole('listitem')[0] as HTMLElement
    act(() => first.focus())
    expect(first).toHaveAccessibleDescription(/Row 0/)
    hover(wrap, at(4))
    expect(card()).toHaveTextContent('Row 4')
    // The card is not that row's description while it is another's.
    expect(first).not.toHaveAttribute('aria-describedby')
    leave(wrap)
    expect(card()).toHaveTextContent('Row 0')
    expect(first).toHaveAccessibleDescription(/Row 0/)
  })

  test('in columns, the one under the pointer', () => {
    // Two columns side by side, five rows each.
    const wrap = chart(180, (index) => ({
      top: 34 + (index % 5) * 26,
      left: index < 5 ? 100 : 240,
      width: 100,
    }))
    hover(wrap, at(1, 150))
    expect(card()).toHaveTextContent('Row 1')
    hover(wrap, at(1, 290))
    expect(card()).toHaveTextContent('Row 6')
  })
})

test('Change and Segments: a tapped dot’s card is the chart’s, never drawn in the plot, never past its edge', () => {
  const inside = () => {
    const box = card() as HTMLElement
    expect(parseFloat(box.style.left)).toBeGreaterThanOrEqual(0)
    expect(parseFloat(box.style.left) + CARD.width).toBeLessThanOrEqual(CHART.width)
  }
  const change = render(
    <ChangeDots
      rows={[
        testRow({ group: { country_code: 1 }, stat: 'change', estimate: 0.3 }),
        testRow({ group: { country_code: 22 }, stat: 'change', estimate: -0.7 }),
      ]}
      meta={testMeta}
      color="var(--series-1)"
      countryDomain={['Testland', 'United States']}
    />,
  )
  /** The screen point of the chart's nth row, where the chart put it. */
  const middleOf = (index: number) => {
    const { top, height } = (screen.getAllByRole('listitem')[index] as HTMLElement).style
    return { clientX: 200, clientY: CHART.top + parseFloat(top) + parseFloat(height) / 2 }
  }
  const wrapOf = (container: Element) => container.querySelector('svg')?.parentElement as Element
  for (const [index, country] of ['Testland', 'United States'].entries()) {
    tap(wrapOf(change.container), middleOf(index))
    expect(card()).toHaveTextContent(country)
    expect(change.container.querySelector('[aria-label="tip"]')).toBeNull()
    inside()
  }
  change.unmount()

  const segments = render(
    <SmallMultiples
      rows={[1, 2].map((gender) =>
        testRow({ group: { country_code: 1, gender }, estimate: 7 + gender / 10 }),
      )}
      meta={testMeta}
      responseMeta={testResponseMeta({ by: ['country_code', 'gender'] })}
      variable={happyVariable}
      color="var(--series-1)"
      levelColumn="gender"
      levelDomain={['Male', 'Female']}
      sort="estimate"
    />,
  )
  tap(wrapOf(segments.container), middleOf(0))
  expect(card()).toHaveTextContent('Male')
  expect(card()).toHaveTextContent('Mean: 7.10')
  expect(segments.container.querySelector('[aria-label="tip"]')).toBeNull()
  inside()
})
