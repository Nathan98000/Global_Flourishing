// Dots on their CI lines, the marks Change (ChangeDots.tsx) and the
// Segments panels (SmallMultiples.tsx) are built from. One hue; the
// level axis carries identity. Every cell is shown (ADR-0011): a level
// with no computable interval draws its dot without a line, and its
// hover card says why; one few people are behind is hollow (ADR-0031).

import * as Plot from '@observablehq/plot'
import type { EstimateRow, Meta } from '../api/types'
import { columnLabel, groupValueLabel } from '../labels'
import {
  INTERVAL_WIDTH,
  dotStyle,
  intervalColor,
  isThin,
  plotCI,
  plotValue,
  tipText,
  type TipContext,
} from './theme'

export interface DotEntry {
  row: EstimateRow
  /** y — the breakdown level's display label. */
  level: string
  /** fy — the facet label (country), when faceted. */
  facet: string
  /** fx — a column facet (a second breakdown), when faceted both ways. */
  column?: string
  value: number | null
  ci: [number, number] | null
  /** The hover card's heading and the line under it (theme.ts tipText);
   * absent, the facet, column and level name the dot in one line. */
  heading?: string
  detail?: string
}

/** A dot's hover card: what it is, then its value, CI and n. */
export function dotTip(entry: DotEntry, context: TipContext = {}): string {
  const heading =
    entry.heading ?? [entry.facet, entry.column, entry.level].filter(Boolean).join(' · ')
  return tipText(entry.row, heading, { ...context, detail: entry.detail })
}

export type LevelLabeler = (column: string, value: string | number) => string | undefined

export function dotEntries(
  rows: EstimateRow[],
  meta: Meta,
  levelColumn: string,
  facetColumn: string | null,
  labeler?: LevelLabeler,
): DotEntry[] {
  return rows.map((row) => {
    const level = groupValueLabel(levelColumn, row.group[levelColumn] ?? null, meta, labeler)
    const facet = facetColumn
      ? groupValueLabel(facetColumn, row.group[facetColumn] ?? null, meta, labeler)
      : ''
    return {
      row,
      level,
      facet,
      value: plotValue(row),
      ci: plotCI(row),
      // The card names the panel (a country), then the level by its
      // breakdown: "Indonesia", "Age band: 30–39".
      heading: facet || level,
      detail: facet ? `${columnLabel(levelColumn, meta)}: ${level}` : undefined,
    }
  })
}

export function dotMarks(
  entries: DotEntry[],
  color: string,
  facetChannel: Record<string, string> = {},
) {
  const valid = entries.filter((entry) => entry.value !== null)
  return [
    Plot.ruleY(
      valid.filter((entry) => entry.ci !== null),
      {
        ...facetChannel,
        y: 'level',
        x1: (entry: DotEntry) => entry.ci?.[0],
        x2: (entry: DotEntry) => entry.ci?.[1],
        stroke: intervalColor(color),
        strokeWidth: INTERVAL_WIDTH,
        // An interval past the measure's own limit is clipped at the frame.
        clip: true,
      },
    ),
    Plot.dot(valid, {
      ...facetChannel,
      y: 'level',
      x: 'value',
      ...dotStyle(
        () => color,
        (entry: DotEntry) => isThin(entry.row),
      ),
    }),
  ]
}
