// The Codebook's "Chart it" links: the Atlas for a question asked in its
// one year, Segments — on a year it was asked — for any other (ADR-0037).

import { describe, expect, test } from 'vitest'
import { chartLink } from '../state/chartLink'

describe('chartLink', () => {
  test('a question asked in 2024 is charted on the Atlas, with no year in the link', () => {
    expect(chartLink({ name: 'HAPPY', waves_available: ['Y1', 'Y2'] })).toEqual({
      to: '/',
      search: { outcome: 'HAPPY' },
    })
  })

  test('one asked only in 2023, or only at midyear, is charted on Segments at that year', () => {
    expect(chartLink({ name: 'TRAITS1', waves_available: ['Y1'] })).toEqual({
      to: '/segments',
      search: { outcome: 'TRAITS1', wave: 'Y1' },
    })
    expect(chartLink({ name: 'BEAUTY', waves_available: ['MY'] })).toEqual({
      to: '/segments',
      search: { outcome: 'BEAUTY', wave: 'MY' },
    })
  })
})
