// URL state round-trip: parse → serialize → parse reproduces the view,
// defaults stay out of the URL, invalid values degrade with a notice.

import { describe, expect, test } from 'vitest'
import type { VariableSummary } from '../api/types'
import { formsOf, matchRank, searchMeasures, stemOf } from '../components/controls/QuestionPicker'
import {
  ATLAS_DEFAULTS,
  CHANGE_DEFAULTS,
  CORRELATES_DEFAULTS,
  DEFAULT_PAIR,
  atlasRequest,
  atlasSearchParams,
  breakdownsRequest,
  breakdownsSearchParams,
  changeRequest,
  changeSearchParams,
  compareRedirectSearch,
  correlatesAcrossCountries,
  correlatesRequest,
  correlatesSearchParams,
  firstQuestion,
  pairRequest,
  relatedQuestion,
  secondQuestion,
  viewPatch,
  tableRequest,
  parseAtlasSearch,
  parseBreakdownsSearch,
  parseChangeSearch,
  parseCodebookSearch,
  parseCorrelatesSearch,
  parseStatesSearch,
  parseWhatMattersSearch,
  statesRequest,
  statesSearchParams,
  whatMattersRequest,
  whatMattersSearchParams,
} from '../state/search'
import { parseSearchString, stringifySearch } from '../state/searchCodec'
import { attendVariable, happyVariable, sfiVariable } from '../test-utils/fixtures'

describe('search codec', () => {
  test('repeated keys become arrays and round-trip API-style', () => {
    const raw = parseSearchString('?outcome=HAPPY&by=country_code&by=age_band')
    expect(raw).toEqual({ outcome: 'HAPPY', by: ['country_code', 'age_band'] })
    expect(stringifySearch(raw)).toBe('?outcome=HAPPY&by=country_code&by=age_band')
  })

  test('empty, undefined and false are omitted; true serializes bare', () => {
    expect(stringifySearch({ a: undefined, b: null, c: false, d: true, e: [] })).toBe('?d=true')
    expect(stringifySearch({})).toBe('')
  })
})

describe('atlas search', () => {
  test('defaults apply and are omitted from the URL', () => {
    const search = parseAtlasSearch({})
    expect(search).toEqual(ATLAS_DEFAULTS)
    expect(stringifySearch(atlasSearchParams(search))).toBe('')
  })

  test('a full URL round-trips exactly', () => {
    const raw = parseSearchString('?outcome=HAPPY&countries=1,22&dir=asc')
    const search = parseAtlasSearch(raw)
    expect(search.outcome).toBe('HAPPY')
    expect(search.countries).toEqual([1, 22])
    expect(search.dir).toBe('asc')
    const serialized = stringifySearch(atlasSearchParams(search))
    expect(serialized).toBe('?outcome=HAPPY&dir=asc&countries=1%2C22')
    expect(parseAtlasSearch(parseSearchString(serialized))).toEqual(search)
  })

  test('the URL names no year (ADR-0037): an old wave=Y2 is dropped in silence, another year reported', () => {
    const search = parseAtlasSearch(parseSearchString('?outcome=HAPPY&wave=Y2'))
    expect('wave' in search).toBe(false)
    expect(search.invalid).toBeUndefined()
    expect(stringifySearch(atlasSearchParams(search))).toBe('?outcome=HAPPY')
    for (const wave of ['Y1', 'MY']) {
      expect(parseAtlasSearch(parseSearchString(`?wave=${wave}`)).invalid).toEqual(['wave'])
    }
  })

  test('an old A–Z link (sort=name) opens the value order, its dir dropped, no notice (ADR-0029)', () => {
    for (const dir of ['asc', 'desc', undefined]) {
      const search = parseAtlasSearch(
        parseSearchString(`?outcome=HAPPY&sort=name${dir ? `&dir=${dir}` : ''}`),
      )
      expect(search.sort).toBe('estimate')
      expect(search.dir).toBeUndefined()
      expect(search.invalid).toBeUndefined()
      // Serializing never writes `name` again.
      expect(stringifySearch(atlasSearchParams(search))).toBe('?outcome=HAPPY')
    }
  })

  test('an old view=map URL loads the chart and raises no notice (ADR-0016)', () => {
    const search = parseAtlasSearch(parseSearchString('?outcome=HAPPY&view=map'))
    expect(search.outcome).toBe('HAPPY')
    expect('view' in search).toBe(false)
    expect(search.invalid).toBeUndefined()
    expect(stringifySearch(atlasSearchParams(search))).toBe('?outcome=HAPPY')
  })

  test('invalid values degrade to defaults and are reported, not thrown', () => {
    const search = parseAtlasSearch({ wave: 'Y9', sort: 'pie', countries: 'x,y' })
    expect(search.sort).toBe('estimate')
    expect(search.countries).toEqual([])
    expect(search.invalid).toEqual(['wave', 'sort', 'countries'])
    // Serialization keeps the rejected raw params (they are what was
    // typed), so any re-parse — including the router's own URL
    // normalization — recomputes the SAME full notice (F5)…
    const serialized = stringifySearch(atlasSearchParams(search))
    expect(serialized).toBe('?sort=pie&countries=x%2Cy&wave=Y9')
    expect(parseAtlasSearch(parseSearchString(serialized)).invalid).toEqual([
      'wave',
      'sort',
      'countries',
    ])
    // …dismissing strips them…
    expect(
      stringifySearch(atlasSearchParams({ ...search, invalid: undefined, invalidRaw: undefined })),
    ).toBe('')
    // …an explicit new value for one control drops only that leftover…
    expect(stringifySearch(atlasSearchParams({ ...search, countries: [22] }))).toBe(
      '?sort=pie&countries=22&wave=Y9',
    )
    // …and a forged ?invalid=wave cannot conjure a notice (the parser
    // recomputes it from the actual params).
    expect(parseAtlasSearch({ invalid: 'wave' }).invalid).toBeUndefined()
  })

  test('a rejected countries value survives the router rebuild (the re-parse sees the typed value)', () => {
    // The rebuild feeds the parser the validated state plus the carried
    // raw: the notice must be recomputed from the raw alone.
    const rebuilt = parseAtlasSearch({ countries: [], invalidRaw: { countries: 'x,y' } })
    expect(rebuilt.invalid).toEqual(['countries'])
    // Repeated keys still combine.
    expect(parseAtlasSearch({ countries: ['1', '22'] }).countries).toEqual([1, 22])
  })

  test('dir rides the URL only when it reverses the default (highest first)', () => {
    expect(stringifySearch(atlasSearchParams(parseAtlasSearch({ dir: 'desc' })))).toBe('')
    expect(stringifySearch(atlasSearchParams(parseAtlasSearch({ dir: 'asc' })))).toBe('?dir=asc')
    expect(stringifySearch(atlasSearchParams(parseAtlasSearch({ sort: 'estimate' })))).toBe('')
    expect(parseAtlasSearch({ dir: 'sideways' }).invalid).toEqual(['dir'])
  })

  test('topic (mid-selection) round-trips; absent = inferred from the measure', () => {
    expect(parseAtlasSearch({}).topic).toBeUndefined()
    const search = parseAtlasSearch({ topic: 'wellbeing' })
    expect(search.topic).toBe('wellbeing')
    expect(stringifySearch(atlasSearchParams(search))).toBe('?topic=wellbeing')
    expect(parseAtlasSearch({ topic: 'not a name!' }).invalid).toEqual(['topic'])
  })

  test('the request uses the API names and the server default stat', () => {
    const search = parseAtlasSearch({ outcome: 'HAPPY' })
    const request = atlasRequest(search, happyVariable)
    expect(request).toEqual({
      outcome: 'HAPPY',
      wave: 'Y2',
      stat: 'mean',
      by: ['country_code'],
    })
    // Another page reads the same by-country file at its own year.
    expect(atlasRequest(search, happyVariable, 'Y1').wave).toBe('Y1')
    expect(atlasRequest({ ...search, stat: 'distribution' }, happyVariable).stat).toBe(
      'distribution',
    )
    // A categorical question's distribution is its share at every answer:
    // the proportion file (ADR-0025).
    expect(
      atlasRequest({ ...search, outcome: 'ATTEND_SVCS', stat: 'distribution' }, attendVariable)
        .stat,
    ).toBe('proportion')
  })
})

describe('breakdowns search', () => {
  test('by accepts one or two non-country dimensions', () => {
    expect(parseBreakdownsSearch({ by: 'gender' }).by).toEqual(['gender'])
    expect(parseBreakdownsSearch({ by: ['gender', 'ATTEND_SVCS'] }).by).toEqual([
      'gender',
      'ATTEND_SVCS',
    ])
    expect(parseBreakdownsSearch({ by: 'country_code' }).invalid).toEqual(['by'])
    expect(parseBreakdownsSearch({ by: ['a', 'b', 'c'] }).invalid).toEqual(['by'])
    expect(parseBreakdownsSearch({ by: ['gender', 'gender'] }).invalid).toEqual(['by'])
  })

  test('country_code leads the request by-list', () => {
    const search = parseBreakdownsSearch({ outcome: 'HAPPY', by: 'gender' })
    expect(breakdownsRequest(search, happyVariable).by).toEqual(['country_code', 'gender'])
  })

  test('defaults are omitted; non-defaults serialize API-style', () => {
    expect(stringifySearch(breakdownsSearchParams(parseBreakdownsSearch({})))).toBe('')
    const search = parseBreakdownsSearch({ by: ['gender', 'ATTEND_SVCS'], sort: 'gap' })
    expect(stringifySearch(breakdownsSearchParams(search))).toBe(
      '?by=gender&by=ATTEND_SVCS&sort=gap',
    )
  })

  test('an old A–Z link (sort=name) opens the value order, its dir dropped, no notice (ADR-0029)', () => {
    const search = parseBreakdownsSearch(parseSearchString('?by=gender&sort=name&dir=desc'))
    expect(search.sort).toBe('estimate')
    expect(search.dir).toBeUndefined()
    expect(search.invalid).toBeUndefined()
    expect(stringifySearch(breakdownsSearchParams(search))).toBe('?by=gender')
    // A gap order keeps its own direction.
    expect(parseBreakdownsSearch({ sort: 'gap', dir: 'asc' })).toMatchObject({
      sort: 'gap',
      dir: 'asc',
    })
    expect(parseBreakdownsSearch({ sort: 'size' }).invalid).toEqual(['sort'])
  })

  test('a retired Compare link keeps only a valid outcome and wave', () => {
    expect(
      compareRedirectSearch(
        parseSearchString('?countries=1%2C22&wave=Y2&by=gender&outcome=HAPPY&topic=wellbeing'),
      ),
    ).toEqual({ outcome: 'HAPPY', wave: 'Y2' })
    // An invalid value is dropped, not carried into a notice.
    expect(compareRedirectSearch({ outcome: 'not a name', wave: 'Y9' })).toEqual({})
    expect(compareRedirectSearch({ countries: '1,2' })).toEqual({})
  })
})

describe('codebook search', () => {
  test('parses and clamps', () => {
    const search = parseCodebookSearch({ q: 'happy', family: 'wellbeing', wave: 'Y2' })
    expect(search).toEqual({ q: 'happy', family: 'wellbeing', wave: 'Y2' })
    expect(parseCodebookSearch({ q: 'x'.repeat(500) }).q).toHaveLength(200)
    expect(parseCodebookSearch({ wave: 'nope' }).invalid).toEqual(['wave'])
  })
})

describe('change search (Phase 5)', () => {
  test('defaults are 2023 → 2024 and stay out of the URL', () => {
    const search = parseChangeSearch({})
    expect(search).toEqual(CHANGE_DEFAULTS)
    expect(stringifySearch(changeSearchParams(search))).toBe('')
    expect(changeRequest(search)).toEqual({
      outcome: 'sfi',
      from: 'Y1',
      to: 'Y2',
      via: undefined,
      by: ['country_code'],
    })
  })

  test('a full URL round-trips with the API names', () => {
    const raw = parseSearchString('?outcome=BALANCE&via=MY&dir=asc&countries=1,22')
    const search = parseChangeSearch(raw)
    expect(search.via).toBe('MY')
    expect(search.sort).toBe('change')
    expect(search.countries).toEqual([1, 22])
    const serialized = stringifySearch(changeSearchParams(search))
    expect(serialized).toBe('?outcome=BALANCE&via=MY&dir=asc&countries=1%2C22')
    expect(parseChangeSearch(parseSearchString(serialized))).toEqual(search)
    expect(changeRequest(search).via).toBe('MY')
    // Other pairs the API serves.
    expect(stringifySearch(changeSearchParams(parseChangeSearch({ to: 'MY' })))).toBe('?to=MY')
    expect(stringifySearch(changeSearchParams(parseChangeSearch({ from: 'MY', to: 'Y2' })))).toBe(
      '?from=MY',
    )
  })

  test('bad, non-chronological or misplaced waves degrade with a notice', () => {
    expect(parseChangeSearch({ from: 'Y9' }).invalid).toEqual(['from'])
    const backwards = parseChangeSearch({ from: 'Y2', to: 'Y1' })
    expect([backwards.from, backwards.to]).toEqual(['Y1', 'Y2'])
    expect(backwards.invalid).toEqual(['from', 'to'])
    // A pair that collapses onto one wave is rejected too.
    const same = parseChangeSearch({ from: 'MY', to: 'MY' })
    expect([same.from, same.to]).toEqual(['MY', 'Y2'])
    expect(same.invalid).toEqual(['to'])
    // via only exists between 2023 and 2024.
    const misplaced = parseChangeSearch({ to: 'MY', via: 'MY' })
    expect(misplaced.via).toBeUndefined()
    expect(misplaced.invalid).toEqual(['via'])
    expect(parseChangeSearch({ via: 'Y2' }).invalid).toEqual(['via'])
    expect(parseChangeSearch({ sort: 'level' }).invalid).toEqual(['sort'])
  })

  test('an old A–Z link (sort=name) opens the change order, its dir dropped, no notice (ADR-0029)', () => {
    const search = parseChangeSearch(parseSearchString('?outcome=BALANCE&sort=name&dir=desc'))
    expect(search.sort).toBe('change')
    expect(search.dir).toBeUndefined()
    expect(search.invalid).toBeUndefined()
    expect(stringifySearch(changeSearchParams(search))).toBe('?outcome=BALANCE')
  })
})

describe('what-matters search (Phase 5)', () => {
  test('defaults: the matrix by country, no country chosen, split by age band, the first column’s order', () => {
    const search = parseWhatMattersSearch({})
    expect(search).toEqual({
      view: 'country',
      by: 'age_band',
      sort: undefined,
      country: undefined,
      dir: undefined,
      item: undefined,
      qsort: 'estimate',
      qdir: undefined,
    })
    expect(stringifySearch(whatMattersSearchParams(search))).toBe('')
  })

  test('round-trips and degrades', () => {
    const search = parseWhatMattersSearch({
      view: 'within',
      country: '22',
      by: 'gender',
      item: 'NATURE',
      sort: 'MONEY',
      dir: 'asc',
    })
    const serialized = stringifySearch(whatMattersSearchParams(search))
    expect(serialized).toBe('?view=within&country=22&by=gender&item=NATURE&sort=MONEY&dir=asc')
    expect(parseWhatMattersSearch(parseSearchString(serialized))).toEqual(search)
    // The default view never reaches the URL; an unknown one degrades to it.
    expect(stringifySearch(whatMattersSearchParams({ ...search, view: 'country' }))).not.toContain(
      'view=',
    )
    const unknown = parseWhatMattersSearch({ view: 'map' })
    expect(unknown.view).toBe('country')
    expect(unknown.invalid).toEqual(['view'])
    // The other questions' chart orders on its own params, Atlas's
    // default (highest first) omitted from the URL.
    const questions = parseWhatMattersSearch({ view: 'questions', qdir: 'asc' })
    expect(questions).toMatchObject({ qsort: 'estimate', qdir: 'asc', sort: undefined })
    expect(stringifySearch(whatMattersSearchParams(questions))).toBe('?view=questions&qdir=asc')
    expect(stringifySearch(whatMattersSearchParams({ ...questions, qdir: 'desc' }))).toBe(
      '?view=questions',
    )
    expect(parseWhatMattersSearch({ qsort: 'gap' }).invalid).toEqual(['qsort'])
    expect(parseWhatMattersSearch({ qdir: 'up' }).invalid).toEqual(['qdir'])
    // The split's order: an item's highest first, the groups' own from
    // its start; only the other way round reaches the URL.
    const split = (raw: Record<string, unknown>) =>
      stringifySearch(whatMattersSearchParams(parseWhatMattersSearch({ view: 'within', ...raw })))
    expect(split({ gsort: 'MONEY', gdir: 'desc' })).toBe('?view=within&gsort=MONEY')
    expect(split({ gsort: 'MONEY', gdir: 'asc' })).toBe('?view=within&gsort=MONEY&gdir=asc')
    expect(split({ gdir: 'asc' })).toBe('?view=within')
    expect(split({ gdir: 'desc' })).toBe('?view=within&gdir=desc')
    expect(parseWhatMattersSearch({ gdir: 'up' }).invalid).toEqual(['gdir'])
    expect(parseWhatMattersSearch({ country: 'US' }).invalid).toEqual(['country'])
    expect(parseWhatMattersSearch({ country: '0' }).invalid).toEqual(['country'])
    expect(whatMattersRequest('MONEY', happyVariable, 'age_band')).toEqual({
      outcome: 'MONEY',
      wave: 'MY',
      stat: 'mean',
      by: ['country_code', 'age_band'],
    })
  })
})

describe('what-matters order (ADR-0029)', () => {
  test('an old A–Z link opens the first column’s order, its dir dropped, no notice', () => {
    const matrix = parseWhatMattersSearch(parseSearchString('?sort=name&dir=asc'))
    expect(matrix.sort).toBeUndefined()
    expect(matrix.dir).toBeUndefined()
    expect(matrix.invalid).toBeUndefined()
    expect(stringifySearch(whatMattersSearchParams(matrix))).toBe('')
    // An item's code stays, whatever it is: the view reads an unknown one
    // as the first column too, never as A–Z.
    expect(parseWhatMattersSearch({ sort: 'NOT_AN_ITEM' })).toMatchObject({
      sort: 'NOT_AN_ITEM',
      invalid: undefined,
    })
  })

  test('the other questions’ old A–Z link (qsort=name) opens the value order, qdir dropped', () => {
    const questions = parseWhatMattersSearch(
      parseSearchString('?view=questions&qsort=name&qdir=desc'),
    )
    expect(questions).toMatchObject({ qsort: 'estimate', qdir: undefined, invalid: undefined })
    expect(stringifySearch(whatMattersSearchParams(questions))).toBe('?view=questions')
  })
})

describe('states search (Phase 5)', () => {
  test('defaults are the index on the chart, from 2024, nothing in the URL (ADR-0030, ADR-0040)', () => {
    const search = parseStatesSearch({})
    expect(search.outcome).toBe('sfi')
    expect('wave' in search).toBe(false)
    expect(search.states).toEqual([])
    expect('view' in search).toBe(false)
    expect(stringifySearch(statesSearchParams(search))).toBe('')
    expect(statesRequest(search, sfiVariable)).toEqual({
      outcome: 'sfi',
      wave: 'Y2',
      stat: 'mean',
    })
  })

  test('the URL names no year (ADR-0040): an old wave=Y2 is dropped in silence, another year reported', () => {
    const search = parseStatesSearch(parseSearchString('?outcome=HAPPY&wave=Y2'))
    expect(search.invalid).toBeUndefined()
    expect(stringifySearch(statesSearchParams(search))).toBe('?outcome=HAPPY')
    for (const wave of ['Y1', 'MY']) {
      expect(parseStatesSearch(parseSearchString(`?wave=${wave}`)).invalid).toEqual(['wave'])
    }
  })

  test("an old link's adj=true opens the same page without it, and no notice (ADR-0034)", () => {
    const search = parseStatesSearch(parseSearchString('?wave=Y2&adj=true'))
    expect(search.invalid).toBeUndefined()
    expect(search).not.toHaveProperty('adj')
    expect(stringifySearch(statesSearchParams(search))).toBe('')
  })

  test('an old A–Z link (sort=name) opens the value order, its dir dropped, no notice (ADR-0029)', () => {
    const search = parseStatesSearch(parseSearchString('?view=bars&sort=name&dir=asc'))
    expect(search.sort).toBe('estimate')
    expect(search.dir).toBeUndefined()
    expect(search.invalid).toBeUndefined()
    // There is one chart (ADR-0041): an old view=bars link drops it.
    expect(stringifySearch(statesSearchParams(search))).toBe('')
    expect(parseStatesSearch({ dir: 'asc' }).dir).toBe('asc')
  })
})

describe('US States’ states (ADR-0041)', () => {
  test('an old view=map or view=bars link opens the chart without it, and no notice', () => {
    for (const view of ['map', 'bars']) {
      const search = parseStatesSearch(parseSearchString(`?outcome=HAPPY&view=${view}`))
      expect(search.invalid).toBeUndefined()
      expect(stringifySearch(statesSearchParams(search))).toBe('?outcome=HAPPY')
    }
  })

  test('states=NY,TX chooses states; a list with what is no state code is dropped and reported', () => {
    const search = parseStatesSearch(parseSearchString('?states=TX,ny,TX'))
    expect(search).toMatchObject({ states: ['NY', 'TX'], invalid: undefined })
    expect(parseSearchString(stringifySearch(statesSearchParams(search)))).toMatchObject({
      states: 'NY,TX',
    })
    const odd = parseStatesSearch(parseSearchString('?states=NY,Texas'))
    expect(odd.states).toEqual([])
    expect(odd.invalid).toEqual(['states'])
  })
})

describe('correlates search (ADR-0019)', () => {
  test('defaults apply and are omitted from the URL: Compare two, the default pair', () => {
    const search = parseCorrelatesSearch({})
    expect(search).toEqual(CORRELATES_DEFAULTS)
    expect(search.view).toBe('pair')
    expect(firstQuestion(search)).toBe(DEFAULT_PAIR.a)
    expect(secondQuestion(search)).toBe(DEFAULT_PAIR.b)
    expect(relatedQuestion(search)).toBe(DEFAULT_PAIR.a)
    expect(stringifySearch(correlatesSearchParams(search))).toBe('')
    // The default pair's own questions stay out of the URL too.
    expect(
      stringifySearch(correlatesSearchParams({ ...search, a: 'WB_TODAY', b: 'INCOME_FEELINGS' })),
    ).toBe('')
  })

  test('Compare two: `a` on the columns, `b` on the rows, round-tripping exactly', () => {
    const raw = parseSearchString('?a=HAPPY&b=LONELY&wave=Y2&country=22&method=spearman')
    const search = parseCorrelatesSearch(raw)
    expect(search).toMatchObject({
      view: 'pair',
      a: 'HAPPY',
      b: 'LONELY',
      wave: 'Y2',
      country: 22,
      method: 'spearman',
    })
    expect(search.invalid).toBeUndefined()
    expect(stringifySearch(correlatesSearchParams(search))).toBe(
      '?a=HAPPY&b=LONELY&wave=Y2&country=22&method=spearman',
    )
    // The rows are the API's y, the columns its x.
    expect(pairRequest(search, { a: 'HAPPY', b: 'LONELY' }, 22)).toEqual({
      y: 'LONELY',
      x: 'HAPPY',
      wave: 'Y2',
      country: 22,
      method: 'spearman',
    })
    // A first question that is the default pair's second takes its first as the second.
    expect(secondQuestion(parseCorrelatesSearch({ a: 'INCOME_FEELINGS' }))).toBe('WB_TODAY')
    const swapped = { ...parseCorrelatesSearch({}), a: 'INCOME_FEELINGS', b: 'WB_TODAY' }
    expect(stringifySearch(correlatesSearchParams(swapped))).toBe('?a=INCOME_FEELINGS')
    expect(parseCorrelatesSearch({ a: '9lives' }).invalid).toEqual(['a'])
    expect(parseCorrelatesSearch({ b: 'no way' }).invalid).toEqual(['b'])
  })

  test('country=all pools every country (ADR-0020): parsed, kept, and sent as pooled', () => {
    const search = parseCorrelatesSearch(parseSearchString('?view=related&country=all'))
    expect(search.country).toBe('all')
    expect(search.invalid).toBeUndefined()
    expect(stringifySearch(correlatesSearchParams(search))).toBe('?view=related&country=all')
    expect(parseCorrelatesSearch({ ...search } as Record<string, unknown>)).toEqual(search)
    expect(correlatesRequest(search, 'HAPPY', 'all')).toEqual({
      outcome: 'HAPPY',
      wave: 'Y1',
      by: [],
      pooled: true,
      method: undefined,
    })
    expect(correlatesRequest(search, 'HAPPY', 22)).toMatchObject({ countries: [22] })
    expect(pairRequest(search, { a: 'HAPPY', b: 'LONELY' }, 'all').country).toBe('all')
    expect(tableRequest(search, ['HAPPY', 'LONELY'], 'all').country).toBe('all')
    expect(parseCorrelatesSearch({ country: 'everywhere' }).invalid).toEqual(['country'])
  })

  test('the view and the scope: an unknown view is reported; the defaults stay out of the URL', () => {
    const related = parseCorrelatesSearch({ view: 'related', outcome: 'HAPPY', scope: 'all' })
    expect(related).toMatchObject({ view: 'related', outcome: 'HAPPY', scope: 'all' })
    expect(stringifySearch(correlatesSearchParams(related))).toBe(
      '?view=related&outcome=HAPPY&scope=all',
    )
    const matrix = parseCorrelatesSearch({ view: 'matrix' })
    expect(stringifySearch(correlatesSearchParams(matrix))).toBe('?view=matrix')
    const bad = parseCorrelatesSearch({ view: 'globe', scope: 'moon' })
    expect(bad.view).toBe('pair')
    expect(bad.scope).toBe('country')
    expect(bad.invalid).toEqual(['view', 'scope'])
  })

  test('old links still land: the ranked list and the matrix are Find related, an old pair is a and b', () => {
    const ranked = parseCorrelatesSearch({ view: 'ranked', outcome: 'HAPPY' })
    expect(ranked).toMatchObject({ view: 'related', outcome: 'HAPPY', scope: 'country' })
    expect(ranked.invalid).toBeUndefined()
    const countries = parseCorrelatesSearch({ view: 'countries', outcome: 'HAPPY' })
    expect(countries).toMatchObject({ view: 'related', outcome: 'HAPPY', scope: 'all' })
    expect(stringifySearch(correlatesSearchParams(countries))).toBe(
      '?view=related&outcome=HAPPY&scope=all',
    )
    // The old Compare two: x was the compared question, outcome the measure.
    const pair = parseCorrelatesSearch({ view: 'pair', outcome: 'HAPPY', x: 'LONELY' })
    expect(pair).toMatchObject({ view: 'pair', a: 'LONELY', b: 'HAPPY', outcome: undefined })
    expect(stringifySearch(correlatesSearchParams(pair))).toBe('?a=LONELY&b=HAPPY')
    expect(parseCorrelatesSearch({ view: 'pair', x: '9lives' }).invalid).toEqual(['x'])
    // An old link that named only the measure (the ranked list was the
    // default): its question is Compare two's first.
    const bare = parseCorrelatesSearch({ outcome: 'HAPPY', topic: 'wellbeing' })
    expect(bare).toMatchObject({ view: 'pair', a: 'HAPPY', outcome: undefined })
    expect(bare.invalid).toBeUndefined()
    // Every re-parse of what a parse made is the same state.
    for (const search of [ranked, countries, pair, bare]) {
      expect(parseCorrelatesSearch({ ...search } as Record<string, unknown>)).toEqual(search)
    }
  })

  test('state carries across views: one first question, named for the view on screen', () => {
    const pair = parseCorrelatesSearch({ a: 'HAPPY', b: 'LONELY' })
    const toRelated = { ...pair, ...viewPatch(pair, 'related') }
    expect(toRelated).toMatchObject({ view: 'related', outcome: 'HAPPY', a: undefined })
    expect(relatedQuestion(toRelated)).toBe('HAPPY')
    expect(stringifySearch(correlatesSearchParams(toRelated))).toBe(
      '?view=related&b=LONELY&outcome=HAPPY',
    )
    const back = { ...toRelated, ...viewPatch(toRelated, 'pair') }
    expect(back).toMatchObject({ view: 'pair', a: 'HAPPY', b: 'LONELY', outcome: undefined })
    expect(stringifySearch(correlatesSearchParams(back))).toBe('?a=HAPPY&b=LONELY')
    // Compare several keeps both names as they are.
    const toMatrix = { ...pair, ...viewPatch(pair, 'matrix') }
    expect(toMatrix).toMatchObject({ view: 'matrix', a: 'HAPPY', b: 'LONELY' })
    expect(firstQuestion(toMatrix)).toBe('HAPPY')
    // A hand-made link names Find related's question `a`: read as `outcome`.
    expect(parseCorrelatesSearch({ view: 'related', a: 'HAPPY' })).toMatchObject({
      outcome: 'HAPPY',
      a: undefined,
    })
  })

  test("Compare several: `view=matrix` and the table's questions (`vars`, 2 to 10, in order)", () => {
    const table = parseCorrelatesSearch(parseSearchString('?view=matrix&vars=HAPPY,LONELY,sfi'))
    expect(table).toMatchObject({ view: 'matrix', vars: ['HAPPY', 'LONELY', 'sfi'] })
    expect(table.invalid).toBeUndefined()
    expect(stringifySearch(correlatesSearchParams(table))).toBe(
      '?view=matrix&vars=HAPPY%2CLONELY%2Csfi',
    )
    // Repeated keys read the same.
    expect(parseCorrelatesSearch({ vars: ['HAPPY', 'LONELY'] }).vars).toEqual(['HAPPY', 'LONELY'])
    expect(tableRequest(table, ['HAPPY', 'LONELY'], 22)).toEqual({
      vars: ['HAPPY', 'LONELY'],
      wave: 'Y1',
      country: 22,
      method: undefined,
    })
    // One, eleven, a repeat or a bad name: reported, and the default stands.
    const eleven = Array.from({ length: 11 }, (_, i) => `Q${i}`).join(',')
    for (const bad of ['HAPPY', eleven, 'HAPPY,HAPPY', 'HAPPY,9lives']) {
      const parsed = parseCorrelatesSearch({ vars: bad })
      expect(parsed.vars).toBeUndefined()
      expect(parsed.invalid).toEqual(['vars'])
    }
    expect(parseCorrelatesSearch({ view: 'matrix' }).vars).toBeUndefined()
    // The order: as added by default (never in the URL), or similar together.
    const similar = parseCorrelatesSearch({ view: 'matrix', order: 'similar' })
    expect(similar.order).toBe('similar')
    expect(stringifySearch(correlatesSearchParams(similar))).toBe('?view=matrix&order=similar')
    expect(stringifySearch(correlatesSearchParams({ ...similar, order: 'added' }))).toBe(
      '?view=matrix',
    )
    expect(parseCorrelatesSearch({ order: 'random' }).invalid).toEqual(['order'])
  })

  test('invalid values degrade to defaults with a notice, and stay in the URL until dismissed', () => {
    const raw = parseSearchString('?a=HAPPY&country=abc&adjusted=maybe&method=kendall&wave=Y9')
    const search = parseCorrelatesSearch(raw)
    expect(search.a).toBe('HAPPY')
    expect(search.country).toBeUndefined()
    expect(search.method).toBeUndefined()
    expect(search.wave).toBe(CORRELATES_DEFAULTS.wave)
    expect(search.invalid).toEqual(['wave', 'country', 'method', 'adjusted'])
    // The rejected raws ride along, so a re-parse reports the same notice.
    const again = parseCorrelatesSearch(correlatesSearchParams(search))
    expect(again.invalid).toEqual(['wave', 'country', 'method', 'adjusted'])
    // Dismissed: they drop out.
    expect(
      stringifySearch(
        correlatesSearchParams({ ...search, invalid: undefined, invalidRaw: undefined }),
      ),
    ).toBe('?a=HAPPY')
    // country=0 and an unknown name are rejected too.
    expect(parseCorrelatesSearch({ country: '0' }).invalid).toEqual(['country'])
    expect(parseCorrelatesSearch({ view: 'related', outcome: '9lives' }).invalid).toEqual([
      'outcome',
    ])
  })

  test("the adjusted model left the page: an old link's `adjusted` is reported, whatever it says", () => {
    for (const value of ['true', 'false', 'yes']) {
      const search = parseCorrelatesSearch({ a: 'HAPPY', adjusted: value })
      expect(search.invalid).toEqual(['adjusted'])
      expect(search).not.toHaveProperty('adjusted')
      // It stays in the URL (so the notice survives a re-parse) until dismissed.
      expect(stringifySearch(correlatesSearchParams(search))).toBe(`?a=HAPPY&adjusted=${value}`)
      expect(
        stringifySearch(
          correlatesSearchParams({ ...search, invalid: undefined, invalidRaw: undefined }),
        ),
      ).toBe('?a=HAPPY')
    }
  })

  test('the requests carry the API vocabulary, and never the adjusted model', () => {
    const search = parseCorrelatesSearch({ method: 'spearman', adjusted: 'true' })
    expect(correlatesRequest(search, 'HAPPY', 9)).toEqual({
      outcome: 'HAPPY',
      wave: 'Y1',
      by: [],
      countries: [9],
      method: 'spearman',
    })
    expect(correlatesAcrossCountries(search, 'HAPPY', ['LONELY', 'BALANCE'])).toEqual({
      outcome: 'HAPPY',
      wave: 'Y1',
      against: ['LONELY', 'BALANCE'],
      by: ['country_code'],
      method: 'spearman',
    })
  })
})

describe("the question picker's search ranking (H9)", () => {
  // The release's own names (and a line of wording each), in catalog order.
  const question = (name: string, display_name: string, wording: string | null = null) =>
    ({ name, display_name, wording, label: null, servable: true }) as VariableSummary
  const catalog = [
    question('sfi_relationships', 'SFI: close social relationships', null),
    question('sfi_happiness', 'SFI: happiness & life satisfaction', null),
    question('sfi_meaning', 'SFI: meaning & purpose', null),
    question('sfi_character', 'SFI: character & virtue', null),
    question(
      'SAT_RELATNSHP',
      'Satisfying relationships',
      'My relationships are as satisfying as I would want them to be.',
    ),
    question(
      'LIFE_SAT',
      'Life satisfaction',
      'Overall, how satisfied are you with life as a whole these days?',
    ),
    question(
      'GIVE_UP',
      'Delaying happiness for later gain',
      'I am always able to give up some happiness now for greater happiness later.',
    ),
    question('HAPPY', 'Happiness', 'In general, how happy or unhappy do you usually feel?'),
    question(
      'SAT_LIVE',
      'Satisfied with where you live',
      'Are you satisfied with the city or area where you live?',
    ),
    question(
      'MEANINGFUL',
      'Importance: a meaningful life',
      'How important is a meaningful life to you?',
    ),
    question(
      'WORTHWHILE',
      'Doing worthwhile things',
      'Overall, to what extent do you feel the things you do in your life are worthwhile?',
    ),
    question(
      'DEPRESSED',
      'Feeling down or depressed',
      'Over the last two weeks, how often have you been bothered by feeling down, depressed or hopeless?',
    ),
    question('LONELY', 'Not feeling lonely', 'How often do you feel lonely?'),
  ]
  const names = (query: string) => searchMeasures(catalog, query).map((entry) => entry.name)

  test('a match in the name comes first: a whole word, in any of its forms, then shorter names', () => {
    expect(names('satisfied')[0]).toBe('LIFE_SAT')
    expect(names('happiness')[0]).toBe('HAPPY')
    expect(names('meaning').slice(0, 2)).toContain('sfi_meaning')
    // A name before a line of wording that says the same.
    expect(names('worthwhile')).toEqual(['WORTHWHILE'])
    expect(names('happiness')).toEqual(['HAPPY', 'GIVE_UP', 'sfi_happiness'])
    expect(names('satisfied')).toEqual(['LIFE_SAT', 'SAT_LIVE', 'sfi_happiness', 'SAT_RELATNSHP'])
  })

  test('the stems work both ways', () => {
    expect(names('depression')).toContain('DEPRESSED')
    expect(names('loneliness')).toContain('LONELY')
    expect(names('lonely')).toContain('LONELY')
    expect(stemOf('depression')).toBe('depress')
    expect(formsOf('loneliness')).toEqual(['loneliness', 'loneli', 'lonely'])
  })

  test('a whole word before the start of a word, and the name before the wording', () => {
    const list = [
      question('A', 'Meaningful work', null),
      question('B', 'Meaning in life', null),
      question('C', 'Purpose', 'What gives your life meaning?'),
    ]
    expect(searchMeasures(list, 'meaning').map((entry) => entry.name)).toEqual(['B', 'A', 'C'])
    expect(matchRank(list[0] as VariableSummary, 'meaning')).toBe(1)
    expect(matchRank(list[1] as VariableSummary, 'meaning')).toBe(0)
    expect(matchRank(list[2] as VariableSummary, 'meaning')).toBe(3)
  })
})
