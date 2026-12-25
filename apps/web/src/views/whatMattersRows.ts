// The What Matters view's row bookkeeping, kept out of the component so
// fast refresh stays clean: the seven items' rows as one set, the row
// order a matrix and its CSV share (countries, or one country's
// groups), the matrix's one tint window, and the columns' labels and
// width.

import type {
  EstimateResponse,
  EstimateRow,
  Meta,
  VariableDetail,
  VariableSummary,
} from '../api/types'
import { capitalize } from '../charts/ChartFigure'
import { countWord } from '../format'
import { groupValueLabel, lowerFirst, outcomeLevels } from '../labels'
import type { SortDir } from '../sortRows'

/** A matrix column's label: the item's `short_label` when the catalog
 * carries one, else its display name without the leading "Importance: "
 * — "Being a good person", "Money" — first letter capitalized; the
 * heading says they were rated by importance once, not every column. (The
 * catalog serves no variable-level `short_label` today — only answer
 * labels have one — so every column takes the fallback until it does.) */
export function itemLabel(item: VariableSummary & { short_label?: string | null }): string {
  const short = item.short_label?.trim()
  if (short) return short
  const name = item.display_name.replace(/^Importance:\s*/i, '')
  return name.charAt(0).toUpperCase() + name.slice(1)
}

/** What the importance charts hold, under their title: "Seven things,
 * each rated from 0 (not at all important) to 10 (extremely important)."
 * The ends are the item's own value labels; without them, the numbers. */
export function importanceLine(
  count: number,
  item: Pick<VariableSummary, 'min' | 'max'>,
  detail: VariableDetail | undefined,
): string {
  const things = count === 1 ? 'One thing,' : `${capitalize(countWord(count))} things, each`
  if (item.min === null || item.max === null) return `${things} rated by importance.`
  const levels = outcomeLevels(detail)
  const end = (value: number) => {
    const label = levels.find((level) => level.value === value)?.label.trim()
    return label ? `${value} (${lowerFirst(label)})` : String(value)
  }
  return `${things} rated from ${end(item.min)} to ${end(item.max)}.`
}

/** The narrowest text width at which every label wraps to at most
 * `maxLines` lines, breaking only between words and filling each line
 * greedily, as the browser does — so never narrower than the longest
 * word. `measure` is a string's width in the header's face. A line is
 * always a run of consecutive words, so the answer is one of their
 * widths: the smallest that fits. */
export function narrowestWrap(
  labels: readonly string[],
  measure: (text: string) => number,
  maxLines: number,
): number {
  const texts = labels.map((label) => label.split(/\s+/).filter(Boolean))
  const fits = (width: number) =>
    texts.every((words) => {
      let lines = 1
      let line = ''
      for (const word of words) {
        if (measure(word) > width) return false
        const next = line ? `${line} ${word}` : word
        if (line && measure(next) > width) {
          lines += 1
          line = word
        } else {
          line = next
        }
      }
      return lines <= maxLines
    })
  const runs = texts.flatMap((words) =>
    words.flatMap((_, start) =>
      words.slice(start).map((__, length) => words.slice(start, start + length + 1).join(' ')),
    ),
  )
  const widths = [...new Set(runs.map(measure))].sort((a, b) => a - b)
  return widths.find(fits) ?? 0
}

/** The seven items' rows stamped with their `outcome`, for one row set. */
export function rankingRows(
  results: readonly (EstimateResponse | undefined)[],
  items: readonly VariableSummary[],
  countries?: readonly number[],
): EstimateRow[] {
  const rows: EstimateRow[] = []
  results.forEach((response, index) => {
    const item = items[index]
    if (!response || !item) return
    for (const row of response.rows) {
      if (countries && !countries.includes(Number(row.group['country_code']))) continue
      rows.push({ ...row, group: { outcome: item.name, ...row.group } })
    }
  })
  return rows
}

/** One country's items as a list, most important first ("Within a
 * country" with no split): by estimate, high to low; an item without one
 * goes last. Ties keep the columns' order. */
export function rankItems(rows: readonly EstimateRow[]): EstimateRow[] {
  return [...rows].sort((a, b) =>
    a.estimate === null || b.estimate === null
      ? Number(a.estimate === null) - Number(b.estimate === null)
      : b.estimate - a.estimate,
  )
}

/** A matrix's row values by one item's estimate (`sort` = its code),
 * those without one last whatever the direction, ties in the order
 * given. */
function byItem<T extends string | number>(
  values: readonly T[],
  rows: readonly EstimateRow[],
  column: string,
  sort: string,
  dir: SortDir,
): T[] {
  const estimates = new Map<unknown, number>()
  for (const row of rows) {
    if (row.group['outcome'] === sort && row.estimate !== null)
      estimates.set(row.group[column], row.estimate)
  }
  const sign = dir === 'desc' ? 1 : -1
  return [...values].sort((a, b) => {
    const va = estimates.get(a)
    const vb = estimates.get(b)
    if (va === undefined || vb === undefined)
      return Number(va === undefined) - Number(vb === undefined)
    return sign * (vb - va)
  })
}

/** Country codes in the matrix's order: by one item's estimate (the view
 * resolves an absent or unknown `sort` to the first column), countries
 * without an estimate for it last, ties in name order. */
export function matrixCountryOrder(
  rows: readonly EstimateRow[],
  meta: Meta,
  sort: string,
  dir: SortDir,
): number[] {
  const codes = [...new Set(rows.map((row) => Number(row.group['country_code'])))]
  const name = (code: number) => groupValueLabel('country_code', code, meta)
  codes.sort((a, b) => name(a).localeCompare(name(b)))
  return byItem(codes, rows, 'country_code', sort, dir)
}

/** The rows in matrix order (row, then item), for the CSV: rows
 * are `column`'s values in `rowOrder` (countries by default); a value
 * the matrix doesn't show sorts last. */
export function orderMatrixRows(
  rows: readonly EstimateRow[],
  rowOrder: readonly (string | number)[],
  items: readonly VariableSummary[],
  column = 'country_code',
): EstimateRow[] {
  const rowIndex = new Map<unknown, number>(rowOrder.map((value, index) => [value, index]))
  const itemIndex = new Map(items.map((item, index) => [item.name, index]))
  return [...rows].sort(
    (a, b) =>
      (rowIndex.get(a.group[column]) ?? rowOrder.length) -
        (rowIndex.get(b.group[column]) ?? rowOrder.length) ||
      (itemIndex.get(String(a.group['outcome'])) ?? items.length) -
        (itemIndex.get(String(b.group['outcome'])) ?? items.length),
  )
}

/** The country "Within a country" shows until one is chosen: the United
 * States (by its ISO code in meta — the front end owns no country list),
 * else the first country A–Z. */
export function defaultSplitCountry(meta: Pick<Meta, 'countries'>): number | undefined {
  const us = meta.countries.find((country) => country.iso3 === 'USA')
  if (us) return us.code
  return [...meta.countries].sort((a, b) => a.name.localeCompare(b.name))[0]?.code
}

/** One country's rows of the split, as matrix rows: `column`'s levels in
 * the served order (levelDomain's), keeping every level with at least
 * one row — even a row with no estimate or interval (ADR-0011) — and
 * omitting a level the country has no rows for at all (Japan × "Out of
 * work (reserve duty)"). Rows without a level (a missing demographic)
 * are no group. */
export function splitGroupOrder(
  rows: readonly EstimateRow[],
  column: string,
  meta: Pick<Meta, 'breakdown_labels'>,
): (string | number)[] {
  const present = new Set(rows.map((row) => row.group[column]))
  return (meta.breakdown_labels[column]?.levels ?? [])
    .map((level) => level.value)
    .filter((value) => present.has(value))
}

/** The split's groups in the order asked for: by one item's estimate,
 * groups without one last and ties in the groups' own order; with no
 * item, that own order (splitGroupOrder's) or its reverse. */
export function sortSplitGroups(
  groups: readonly (string | number)[],
  rows: readonly EstimateRow[],
  column: string,
  item: string | undefined,
  dir: SortDir,
): (string | number)[] {
  if (item !== undefined) return byItem(groups, rows, column, item, dir)
  return dir === 'desc' ? [...groups].reverse() : [...groups]
}

/** The matrix's seven shades in equal-count steps (ADR-0031): each cell
 * shaded by its rank among the cells shown — its mid-rank, so ties share
 * a shade — so each shade holds about a seventh of the cells, the lowest
 * the lightest and the highest the deepest, on one scale for the whole
 * grid (rows stay comparable). Equal steps over 2.76–9.65 put 126 of 161
 * cells in the two darkest. `cuts` are the lowest value in steps 2 to 7,
 * for the key. Undefined: no estimate to shade. */
export function matrixSteps(
  rows: readonly EstimateRow[],
  steps = 7,
): { lo: number; hi: number; cuts: number[]; step: (value: number) => number } | undefined {
  const values = rows
    .map((row) => row.estimate)
    .filter((value): value is number => value !== null)
    .sort((a, b) => a - b)
  const n = values.length
  if (n === 0) return undefined
  const step = (value: number) => {
    const first = values.findIndex((candidate) => candidate >= value)
    const after = values.findIndex((candidate) => candidate > value)
    const from = first === -1 ? n - 1 : first
    const to = after === -1 ? n - 1 : Math.max(from, after - 1)
    const rank = (from + to) / 2
    return Math.min(steps - 1, Math.floor(((rank + 0.5) / n) * steps))
  }
  const hi = values[n - 1] as number
  const cuts = Array.from(
    { length: steps - 1 },
    (_, index) => values.find((value) => step(value) >= index + 1) ?? hi,
  )
  return { lo: values[0] as number, hi, cuts, step }
}
