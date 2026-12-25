// Where "Chart it" goes from the Codebook: the Atlas, or — for a question
// not asked in the Atlas's one year (ADR-0037) — Segments, which has
// every year, on a year it was asked.

import type { VariableSummary } from '../api/types'
import { SHOWN_WAVE } from './search'

export function chartLink(variable: Pick<VariableSummary, 'name' | 'waves_available'>): {
  to: '/' | '/segments'
  search: { outcome: string; wave?: string }
} {
  const [first] = variable.waves_available
  return first === undefined || variable.waves_available.includes(SHOWN_WAVE)
    ? { to: '/', search: { outcome: variable.name } }
    : { to: '/segments', search: { outcome: variable.name, wave: first } }
}
