// Chart theme: every color is a `var(--token)` string straight into the
// SVG, so charts follow tokens.css (ADR-0010) and no hex ever exists in
// chart code. The matrices' sequential scale is *quantized* onto the seven
// discrete ramp tokens for the same reason (no interpolation, no
// resolved colors). Mark metrics follow the dataviz specs: thin bars
// (≤ 24px), hairline solid grid, 9px dots on a 3px interval (ADR-0034).

import * as Plot from '@observablehq/plot'
import type { EstimateRow, ResponseMeta, VariableSummary } from '../api/types'
import {
  ciLabel,
  formatCI,
  formatCount,
  formatEstimate,
  isShareChangeStat,
  isShareStat,
  roundsToZero,
} from '../format'

export const FONT_FAMILY = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'

export const INK = 'var(--ink)'

/** A hover card's first line — what the mark is: a country, a state, a
 * cell — set in ink at 600 over the card's secondary-ink lines. Plot
 * lays a tip out after this runs (its text is measured once the
 * pointer's render returns), so the heavier line still fits its box. */
const headingFirst: Plot.RenderFunction = (index, scales, values, dimensions, context, next) => {
  const tip = next?.(index, scales, values, dimensions, context) ?? null
  for (const text of tip?.querySelectorAll('text') ?? []) {
    const heading = text.querySelector(':scope > tspan')
    heading?.setAttribute('font-weight', '600')
    heading?.setAttribute('fill', INK)
  }
  return tip
}

/** Every hover card (ADR-0022): the plot font at 13px with room between
 * its lines, the hairline rule as its stroke, its heading set apart;
 * its fill is Plot's --plot-background, which tokens.css sets to the
 * surface (the text is the plot's current colour,
 * secondary ink, AA on that fill). The HTML cards (TipCard.tsx) take the
 * face, size and stroke from here too. */
export const TIP_OPTIONS = {
  fontFamily: FONT_FAMILY,
  fontSize: 13,
  lineHeight: 1.3,
  lineWidth: 30,
  stroke: 'var(--grid)',
  // The card's left edge at the mark — to its right — whenever it fits,
  // so it never covers the rows above (F22); Plot picks another side
  // when it does not.
  preferredAnchor: 'left',
  render: headingFirst,
} as const

export const INK_SECONDARY = 'var(--ink-secondary)'
export const INK_MUTED = 'var(--ink-muted)'
export const GRID = 'var(--grid)'
export const AXIS = 'var(--axis)'
export const SURFACE = 'var(--surface)'
/** A mark that belongs to no series: the bar and the interval of the
 * figure the rows are read against (RankedBar `overall`). */
export const NEUTRAL_MARK = 'var(--ink-muted)'

/** The six fixed SFI domain hues (proposal §4.4 — same hue, every view). */
export const SFI_HUES: Record<string, string> = {
  sfi_happiness: 'var(--sfi-happiness)',
  sfi_health: 'var(--sfi-health)',
  sfi_meaning: 'var(--sfi-meaning)',
  sfi_character: 'var(--sfi-character)',
  sfi_relationships: 'var(--sfi-relationships)',
  sfi_financial: 'var(--sfi-financial)',
}

export const SERIES = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)'] as const

/** The sequential ramp, light → deep: the seven steps the What Matters
 * matrix is quantized onto, and its key shows. */
export const SEQUENTIAL_RAMP = [
  'var(--seq-100)',
  'var(--seq-200)',
  'var(--seq-300)',
  'var(--seq-400)',
  'var(--seq-500)',
  'var(--seq-600)',
  'var(--seq-700)',
] as const

/** Compare two's grid alone steps in nine — the seven, shade for shade,
 * then two deeper — so its fixed bins reach 90% and "Yes" at 84% and at
 * 93% are two shades (ADR-0020). Only the grid, its key and `shareTint`
 * read it: nine steps over a matrix's own range made its page much
 * darker, its deepest three shades hard to tell apart. */
export const SHARE_RAMP = [...SEQUENTIAL_RAMP, 'var(--seq-800)', 'var(--seq-900)'] as const

/** A value in [lo, hi] onto the seven sequential ramp tokens (the What
 * Matters matrix's). */
export function quantizeSequential(domain: [number, number]): (value: number) => string {
  const [lo, hi] = domain
  const steps = SEQUENTIAL_RAMP.length
  return (value: number) => {
    if (hi <= lo) return SEQUENTIAL_RAMP[0]
    const t = Math.min(1, Math.max(0, (value - lo) / (hi - lo)))
    const index = Math.min(steps - 1, Math.floor(t * steps))
    return SEQUENTIAL_RAMP[index] as string
  }
}

/** The diverging ramp (Phase 6): rust for negative associations, the
 * page tone at zero, teal for positive — five tints per sign with a
 * stronger end step, every one designed for ink text on top (the
 * correlates matrix), quantized like the sequential ramp. */
export const DIVERGING_RAMP = [
  'var(--div-n5)',
  'var(--div-n4)',
  'var(--div-n3)',
  'var(--div-n2)',
  'var(--div-n1)',
  'var(--div-0)',
  'var(--div-p1)',
  'var(--div-p2)',
  'var(--div-p3)',
  'var(--div-p4)',
  'var(--div-p5)',
] as const

/** Tint steps per sign of the diverging ramp. */
export const DIVERGING_STEPS = 5

/** Mark-grade hues for a negative / positive association (dots, bars). */
export const NEGATIVE_MARK = 'var(--div-neg-mark)'
export const POSITIVE_MARK = 'var(--div-pos-mark)'
/** A signed value that shows as 0.00: neutral ink, neither sign's hue. */
export const ZERO_MARK = INK_SECONDARY

/** The diverging tint for a value in [−extent, extent], quantized onto
 * the eleven ramp tokens (no interpolation, no resolved colors — a
 * token's change recolors every chart); null → transparent. */
export function divergingTint(value: number | null | undefined, extent = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value) || extent <= 0)
    return 'transparent'
  const unit = Math.max(-1, Math.min(1, value / extent))
  const step = Math.round(unit * DIVERGING_STEPS) + DIVERGING_STEPS
  return DIVERGING_RAMP[step] ?? 'transparent'
}

/** A dot's 95% CI is a line this wide (ADR-0034): thick enough to see
 * past the dot, thinner than it, so the estimate still leads. */
export const INTERVAL_WIDTH = 3

/** The interval's colour under a dot of `color`: a lighter step of the
 * teal the page's own marks wear, a neutral under any other hue. */
export function intervalColor(color: string): string {
  return color === SERIES[0] ? 'var(--interval)' : 'var(--interval-neutral)'
}

/** A dot, 9px across as drawn: solid in its hue, or — for an estimate few
 * people are behind (ADR-0031) — the paper inside a ring in that hue.
 * `scale: null` draws the radius as given; without it Plot runs the
 * channel through its own size scale, which drew every dot at 3px. */
export function dotStyle<Datum>(
  hueOf: (datum: Datum) => string,
  thinOf: (datum: Datum) => boolean,
) {
  return {
    r: { value: (datum: Datum) => (thinOf(datum) ? 3.75 : 4.5), scale: null },
    fill: (datum: Datum) => (thinOf(datum) ? SURFACE : hueOf(datum)),
    stroke: (datum: Datum) => (thinOf(datum) ? hueOf(datum) : 'none'),
    strokeWidth: 1.5,
  } as const
}

/** A whisker's end cap: a vertical tick through the row's centre, drawn
 * by Plot's dot mark as a custom symbol (Plot sizes a symbol πr², so r
 * is the tick's half length). */
const WHISKER_CAP = {
  draw(
    context: { moveTo(x: number, y: number): void; lineTo(x: number, y: number): void },
    size: number,
  ) {
    const half = Math.sqrt(size / Math.PI)
    context.moveTo(0, -half)
    context.lineTo(0, half)
  },
}

/** A CI whisker drawn over a bar: one rule in the page ink, 1.25px,
 * with short end caps (6px) — it reads on the bar's own hue in either
 * theme, and the caps mark where the interval ends. No halo: a
 * surface-coloured one read as a white scratch through the bar (and a
 * whisker in the bar's tone vanished). `y` names the row; `x1` and `x2`
 * are the interval's ends. */
export function whiskerOverBars<Datum>(
  data: Datum[],
  channels: {
    y: string
    x1: (datum: Datum) => number | undefined
    x2: (datum: Datum) => number | undefined
  },
) {
  const ink = { stroke: INK, strokeWidth: 1.25, clip: true } as const
  const cap = { y: channels.y, symbol: WHISKER_CAP, r: 3, fill: 'none', ...ink }
  return [
    Plot.ruleY(data, { ...channels, ...ink }),
    Plot.dot(data, { ...cap, x: channels.x1 }),
    Plot.dot(data, { ...cap, x: channels.x2 }),
  ]
}

/** The hue a signed mark wears: rust below zero, teal above — and a
 * value that shows as 0.00 neutral ink (it has no sign on the page). */
export function signMark(value: number | null | undefined): string {
  if (value === null || value === undefined) return POSITIVE_MARK
  if (roundsToZero(value)) return ZERO_MARK
  return value < 0 ? NEGATIVE_MARK : POSITIVE_MARK
}

/** The one hue an outcome's marks wear, everywhere. */
export function outcomeColor(outcome: string): string {
  return SFI_HUES[outcome] ?? SERIES[0]
}

export const BAR_THICKNESS = 20
export const BAR_RADIUS = 4
export const ROW_HEIGHT = 26
/** Row charts are never laid out shorter than this many rows: with one
 * to three rows the top ticks would touch the first row and a zero rule
 * would be a stub. */
export const MIN_ROWS = 4
/** Facet padding: enough that adjacent panels' tick labels never touch. */
export const FACET_PADDING = 0.16
/** Room under the last row of a panel for its in-panel tick labels. */
export const PANEL_AXIS_INSET = 18

/** Marches with docs/METHODS.md: quantiles ship without CIs for now. */
export function hasCI(row: Pick<EstimateRow, 'ci_lo' | 'ci_hi'>): boolean {
  return row.ci_lo !== null && row.ci_hi !== null
}

/** An estimate few people are behind — the server's flag (ADR-0031: under
 * `meta.suppression.flag_below` people, a share by its group's answerers).
 * It is shown (ADR-0011), hollow, with an asterisk on its value. */
export function isThin(row: Pick<EstimateRow, 'flagged' | 'estimate'>): boolean {
  return row.flagged && row.estimate !== null
}

/** A mark's fill: its hue, or the paper for a thin estimate's hollow mark. */
export function markFill(row: EstimateRow, color: string): string {
  return isThin(row) ? SURFACE : color
}

/** A value as the chart prints it, starred when few people are behind it. */
export function starValue(text: string, row: Pick<EstimateRow, 'flagged' | 'estimate'>): string {
  return isThin(row) ? `${text}*` : text
}

/** The hover card's line for a thin estimate. */
export const THIN_LINE = 'Few people — treat with care'

/** The key's words for the asterisk: "fewer than 30 people". */
export function thinKey(flagBelow: number): string {
  return `fewer than ${formatCount(flagBelow)} people`
}

/** Whether any row on a chart is thin — its key then explains the mark. */
export function anyThin(rows: readonly Pick<EstimateRow, 'flagged' | 'estimate'>[]): boolean {
  return rows.some(isThin)
}

/** The axis names the statistic and the range; the subtitle names the
 * scale's endpoints (labels.ts scaleSubtitle) — never "higher is
 * better" (ADR-0016). */
export function axisLabel(
  variable: Pick<VariableSummary, 'min' | 'max'>,
  responseMeta: Pick<ResponseMeta, 'stat'>,
  levelLabel?: string,
): string {
  if (responseMeta.stat === 'proportion' || responseMeta.stat === 'distribution') {
    const of = levelLabel ? ` of “${levelLabel}”` : ''
    return `Share of people${of} (%)`
  }
  const range =
    variable.min !== null && variable.max !== null ? ` (${variable.min}–${variable.max})` : ''
  const stat = responseMeta.stat === 'quantile' ? 'Median' : 'Weighted mean'
  return `${stat}${range}`
}

/** What a hover card needs beyond the row to say what its number is. */
export interface TipContext {
  /** A line under the heading that places the mark (a breakdown level,
   * a period). */
  detail?: string
  /** The answer a share counts, in its own words ("Yes", "7"). */
  answer?: string
  /** The measure's range: a mean or median reads "on a 0–10 scale". */
  range?: Pick<VariableSummary, 'min' | 'max'>
  /** A derived score: its shares read "scored 7–8", not "answered". */
  score?: boolean
  /** The short card (US States, ADR-0041): no scale after the value, and
   * its people as "N = 1,204". */
  brief?: boolean
}

/** "answered “Yes”", or "answered 7" for a bare number. */
export function answered(answer: string, verb = 'answered'): string {
  return /^[\d.,–−+-]+$/.test(answer) ? `${verb} ${answer}` : `${verb} “${answer}”`
}

/** A hover card's value line: the number, said as what it is — "Mean:
 * 7.71 on a 0–10 scale", "45.0% answered “Yes”", "Mean change: +0.05".
 * Means and shares are never re-coded (ADR-0015). */
export function valueLine(row: EstimateRow, context: TipContext = {}): string {
  if (row.estimate === null) return 'No estimate'
  const value = formatEstimate(row.estimate, row.stat)
  const { min, max } = context.range ?? { min: null, max: null }
  const scale = min !== null && max !== null && !context.brief ? ` on a ${min}–${max} scale` : ''
  switch (row.stat) {
    case 'mean':
      return `Mean: ${value}${scale}`
    case 'quantile':
      return `Median: ${value}${scale}`
    case 'proportion':
    case 'distribution':
      return context.answer
        ? `${value} ${answered(context.answer, context.score ? 'scored' : 'answered')}`
        : `${value} of people`
    case 'change':
      return `Mean change: ${value}`
    case 'change_share':
      return `Change in share: ${value}`
    case 'change_distribution':
      if (context.answer === undefined) return `${value} of people`
      return /^[0.]+$/.test(context.answer)
        ? `${value} gave the same answer both times`
        : `${value} changed their answer by ${context.answer}`
    case 'pearson_r':
    case 'spearman_r':
      return `Correlation: ${value}`
    default:
      return value
  }
}

/** A hover card's interval line: "95% CI: [7.66, 7.76]" — the
 * confidence interval named with the row's own level (`format.ts
 * ciLabel`, never a literal 95), in the brackets every surface uses
 * (`formatCI`). A statistic shipped without one (a median, a plain
 * correlation) gets no line; an estimate with no computable interval
 * says why (ADR-0024). */
export function ciLine(row: EstimateRow): string | undefined {
  if (row.estimate === null) return undefined
  if (hasCI(row)) return `${ciLabel(row.ci_level)}: ${formatCI(row)}`
  if (row.ci_method === 'none') return undefined
  const reason = noIntervalReason(row)
  return reason
    ? `No ${ciLabel(row.ci_level)} — ${reason}`
    : `${ciLabel(row.ci_level)}: none (one sampling unit only)`
}

/** Why an estimate has no interval, when its SE is zero (ADR-0031): one
 * person, or no spread to measure one from. Undefined when the reason is
 * the design's (a lone sampling unit). */
function noIntervalReason(row: EstimateRow): string | undefined {
  const zeroSE = row.se !== null && row.se <= 1e-9
  if (isShareStat(row.stat)) {
    if (!zeroSE || row.estimate === null) return undefined
    return row.estimate <= 0
      ? 'nobody in this group gave this answer'
      : 'everyone in this group gave this answer'
  }
  if (isShareChangeStat(row.stat)) {
    return zeroSE ? 'nobody moved into or out of this answer' : undefined
  }
  if (row.n === 1) return 'one person'
  if (!zeroSE) return undefined
  return row.stat === 'change'
    ? 'everyone changed by the same amount'
    : 'everyone gave the same answer'
}

/** "1 person", "1,204 people". */
export function people(n: number): string {
  return `${formatCount(n)} ${n === 1 ? 'person' : 'people'}`
}

/** A hover card's sample-size line (ADR-0022), in words that say what
 * the count is: a mean rests on everyone who answered ("Based on 1,204
 * people"), a change on the people who answered both times; a share's
 * row counts the people who gave its answer ("312 people in the sample
 * gave this answer"), a transition cell the people who made its move. */
export function sizeLine(row: EstimateRow): string | undefined {
  if (row.estimate === null) return undefined
  const n = row.n
  switch (row.stat) {
    case 'proportion':
    case 'distribution':
      return `${people(n)} in the sample gave this answer`
    case 'transition':
      return `${people(n)} in the sample made this move`
    case 'change_distribution':
      return `${people(n)} in the sample answered this way`
    case 'change':
    case 'change_share':
      return `Based on ${people(n)} who answered both times`
    case 'pearson_r':
    case 'spearman_r':
      return `Based on ${people(n)} who answered both`
    default:
      return `Based on ${people(n)}`
  }
}

/** The short card's sample size (ADR-0041): "N = 1,204" — and, for a
 * share, whose count is the people who gave its answer, "N = 312 who
 * gave this answer": never read as everyone the share is out of. */
export function briefSizeLine(row: EstimateRow): string | undefined {
  if (row.estimate === null) return undefined
  const count = `N = ${formatCount(row.n)}`
  return isShareStat(row.stat) ? `${count} who gave this answer` : count
}

/** A hover card, one line each (ADR-0022): the heading — what the mark
 * is — then the value in words, its CI, and how many people it rests
 * on; a thin estimate says so last (ADR-0031). */
export function tipText(row: EstimateRow, heading: string, context: TipContext = {}): string {
  return [
    heading,
    context.detail,
    valueLine(row, context),
    ciLine(row),
    context.brief ? briefSizeLine(row) : sizeLine(row),
    isThin(row) ? THIN_LINE : undefined,
  ]
    .filter((line): line is string => Boolean(line))
    .join('\n')
}

/** Percent-scaled value for share stats (Plot draws 0–100, not 0–1) and
 * for a share change (percentage points). */
export function plotValue(row: EstimateRow): number | null {
  if (row.estimate === null) return null
  return isShareStat(row.stat) || isShareChangeStat(row.stat) ? row.estimate * 100 : row.estimate
}

export function plotCI(row: EstimateRow): [number, number] | null {
  if (!hasCI(row)) return null
  const scale = isShareStat(row.stat) || isShareChangeStat(row.stat) ? 100 : 1
  return [(row.ci_lo as number) * scale, (row.ci_hi as number) * scale]
}
