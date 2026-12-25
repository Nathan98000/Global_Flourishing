// The one year the Atlas (ADR-0037) and US States (ADR-0040) show: which
// questions they can chart, and what they say to a link that asked for
// another year.

import { isWave, type VariableSummary } from '../api/types'
import { WAVE_TITLES } from '../waves'
import { SHOWN_WAVE, type RawParams } from './search'

/** That year, in words. */
export const YEAR = WAVE_TITLES[SHOWN_WAVE] ?? SHOWN_WAVE

export const askedThisYear = (variable: Pick<VariableSummary, 'waves_available'>): boolean =>
  variable.waves_available.includes(SHOWN_WAVE)

/** An old link to a year the page no longer shows, its only fault. */
export const otherYearAsked = (search: { invalid?: string[]; invalidRaw?: RawParams }): boolean =>
  search.invalid?.length === 1 && isWave(search.invalidRaw?.['wave'])

/** What the page says to it. */
export const OTHER_YEAR = `This page shows ${YEAR} answers only; the link asked for another year.`

/** The picker's line when a search finds nothing. */
export const NO_MATCH_NOTE = `This page lists the questions asked in ${YEAR}; Segments has the other years too.`
