// What Matters (Phase 5): the midyear survey — what people said mattered
// most, as one matrix of countries × the seven importance items (the
// tinted-table component the Correlates view uses); one country's
// ranking as a list, or how it shifts there by age band (or another
// demographic); and
// the family's other questions, chartable one at a time. One of the
// three is on screen at a time (`view`, owner decision 25 Sept 2026):
// the others mount nothing and fetch nothing. The item list comes from
// the catalog by family; the ranking set is navigation copy in topics.ts.

import { getRouteApi, useLocation } from '@tanstack/react-router'
import { useEffect, useMemo, type ChangeEvent, type ReactNode } from 'react'
import { NetworkError } from '../api/errors'
import { useEstimatesMany } from '../api/estimates'
import { useBootStatus, useMeta } from '../api/meta'
import type { EstimateResponse, EstimateRow, Meta, Stat, VariableSummary } from '../api/types'
import { useVariable, useVariables } from '../api/variables'
import { useWarmApi } from '../api/warm'
import { ChartFigure, type CsvExport } from '../charts/ChartFigure'
import { ChartKey } from '../charts/ChartKey'
import { SortHead } from '../charts/SortHead'
import { RankedBar } from '../charts/RankedBar'
import { CSV_SENTENCE, summarizeCells, summarizeExtremes } from '../charts/summary'
import {
  SEQUENTIAL_RAMP,
  THIN_LINE,
  isThin,
  outcomeColor,
  starValue,
  thinKey,
  tipText,
} from '../charts/theme'
import { HEAT_CELL_PAD, HeatTable, headerFont } from '../charts/HeatTable'
import { EmptyState } from '../components/EmptyState'
import { ErrorState } from '../components/ErrorState'
import { PagePlaceholder } from '../components/PagePlaceholder'
import { LoadingBlock } from '../components/Loading'
import { InvalidParamsNotice } from '../components/Notice'
import { OfflineLine } from '../components/StillWorks'
import { LeadLine, WordingPanel } from '../components/WordingPanel'
import { OptionsSheet } from '../components/controls/OptionsSheet'
import { QuestionPicker } from '../components/controls/QuestionPicker'
import { RadioRow, type RadioOption } from '../components/controls/RadioRow'
import { csvLabels, downloadTextFile, responseToCsv } from '../export/csv'
import { exportFilename, type ExportName } from '../export/filename'
import { countWord, formatEstimate } from '../format'
import { columnLabel, groupValueLabel, highestLevel, outcomeLevels, scaleSubtitle } from '../labels'
import { DEFAULT_DIR, reversed, sortAtlasRows, type SortDir } from '../sortRows'
import { searchNavigation } from '../state/navigate'
import {
  NO_SPLIT,
  splitDefaultDir,
  whatMattersRequest,
  whatMattersSearchParams,
  type WhatMattersSearch,
} from '../state/search'
import { splitMidyear } from '../topics'
import { NARROW_VIEWPORT, useMediaQuery } from '../useMediaQuery'
import { WAVE_CHIPS, WAVE_TITLES } from '../waves'
import {
  defaultSplitCountry,
  importanceLine,
  itemLabel,
  matrixCountryOrder,
  matrixSteps,
  narrowestWrap,
  orderMatrixRows,
  rankItems,
  rankingRows,
  sortSplitGroups,
  splitGroupOrder,
} from './whatMattersRows'
import styles from './AtlasView.module.css'
import { keyCiLevel, keyThinBelow, orderPhrase, stateLine } from './viewState'

const route = getRouteApi('/what-matters')

const MIDYEAR_TITLE = WAVE_TITLES['MY'] ?? 'Midyear survey'

const VIEW_OPTIONS: RadioOption<WhatMattersSearch['view']>[] = [
  { value: 'country', label: 'By country' },
  { value: 'within', label: 'Within a country' },
  { value: 'questions', label: 'Other questions' },
]

/** The matrix's column width: seven columns beside the row labels fit
 * the 60rem page column with no sideways scroll, and every label wraps
 * to two lines at most ("A meaningful / life"). */
const MATRIX_COLUMN = 98

/** On a phone the matrix's columns narrow to the least width at which
 * every label wraps to at most three lines, measured in the header's
 * own face (the numbers need far less); elsewhere, MATRIX_COLUMN. */
function useMatrixColumn(labels: readonly string[], narrow: boolean): number {
  return useMemo(() => {
    if (!narrow) return MATRIX_COLUMN
    const context = document.createElement('canvas').getContext('2d')
    if (!context) return MATRIX_COLUMN
    context.font = headerFont()
    const text = narrowestWrap(labels, (value) => context.measureText(value).width, 3)
    return Math.ceil(text) + 2 * HEAT_CELL_PAD
  }, [labels, narrow])
}

/** The in-page anchors the page had before the view switcher: an old
 * link's hash picks the matching view. */
const HASH_VIEWS: Record<string, WhatMattersSearch['view']> = {
  'by-country': 'country',
  'within-country': 'within',
  'other-questions': 'questions',
}

function withMeta(
  rows: EstimateRow[],
  base: EstimateResponse | undefined,
  meta: Meta,
  outcome: string,
  by: string[],
): EstimateResponse {
  const fallback = {
    data_version: meta.data_version,
    outcome,
    scale_type: 'scale_0_10',
    direction: 'higher_better',
    stat: 'mean',
    waves: ['MY'],
    scope: 'global',
    oriented: false,
    weight_key: 'my',
    weight: 'w_l1m',
    se_method: 'taylor',
    ci_level: meta.ci_level,
    suppression: meta.suppression,
    n_frame: 0,
    n_valid: 0,
    by,
    filters: {},
  } satisfies EstimateResponse['meta']
  return { meta: { ...(base?.meta ?? fallback), outcome, by }, rows }
}

export function WhatMattersView() {
  useWarmApi()
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const hash = useLocation({ select: (location) => location.hash })
  const meta = useMeta()
  const boot = useBootStatus()
  const variables = useVariables()
  const narrow = useMediaQuery(NARROW_VIEWPORT)
  const byName = useMemo(() => variables.data?.byName ?? {}, [variables.data])
  const { ranking, chartable } = useMemo(
    () => splitMidyear(variables.data?.list ?? []),
    [variables.data],
  )
  const labels = useMemo(() => ranking.map((entry) => itemLabel(entry)), [ranking])
  const columnWidth = useMatrixColumn(labels, narrow)
  // The country order: by one importance item's value — the first
  // column's (the first item in the server's order) until another is
  // chosen; a code that names no item reads as the first column too.
  const firstColumn = ranking[0]?.name ?? ''
  const matrixSort =
    search.sort !== undefined && ranking.some((entry) => entry.name === search.sort)
      ? search.sort
      : firstColumn
  const dir = search.dir ?? DEFAULT_DIR
  // The other questions' chart keeps its own order (qdir).
  const qdir = search.qdir ?? DEFAULT_DIR

  const setSearch = (patch: Partial<WhatMattersSearch>) => {
    void navigate(searchNavigation(whatMattersSearchParams({ ...search, ...patch })))
  }
  // A column's label sorts the countries by it, highest first; the same
  // label again reverses the order (ADR-0026, ADR-0029). The first
  // column is the default, so it leaves the URL.
  const sortMatrix = (column: string) => {
    if (column === matrixSort) setSearch({ dir: reversed(dir) })
    else setSearch({ sort: column === firstColumn ? undefined : column, dir: undefined })
  }

  // The split's groups: in their own order until an item's label sorts
  // them; an unknown code reads as that order too.
  const splitSort = ranking.some((entry) => entry.name === search.gsort) ? search.gsort : undefined
  const splitDir =
    (splitSort === search.gsort ? search.gdir : undefined) ?? splitDefaultDir(splitSort)
  // As the matrix: a label sorts by its column, the same one again
  // reverses. The corner (no column) goes back to the groups' own order.
  const sortSplit = (column?: string) =>
    setSearch({ gsort: column, gdir: column === splitSort ? reversed(splitDir) : undefined })

  // An old link's anchor (#within-country) selects its view; the hash
  // goes, replacing the entry rather than adding one.
  useEffect(() => {
    const view = HASH_VIEWS[hash]
    if (view === undefined) return
    void navigate(searchNavigation(whatMattersSearchParams({ ...search, view }), { replace: true }))
    // Only a new hash triggers this; the search it carries is current.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hash])

  // 1. The ranking by country: one midyear cross-section per item —
  // also one country's own list, "Within a country" with no split.
  const noSplit = search.by === NO_SPLIT
  const rankingRequests = useMemo(
    () => ranking.map((item) => whatMattersRequest(item.name, item)),
    [ranking],
  )
  const rankingQuery = useEstimatesMany(rankingRequests, {
    enabled: search.view === 'country' || (search.view === 'within' && noSplit),
  })
  // 2. The same seven items split by a demographic; one country's rows
  // are kept (the United States until another is chosen).
  const splitRequests = useMemo(
    () => ranking.map((item) => whatMattersRequest(item.name, item, search.by)),
    [ranking, search.by],
  )
  const splitQuery = useEstimatesMany(splitRequests, {
    enabled: search.view === 'within' && !noSplit,
  })
  // 3. One chartable item by country.
  const item: VariableSummary | undefined =
    (search.item !== undefined ? byName[search.item] : undefined) ?? chartable[0]
  const itemRequests = useMemo(() => (item ? [whatMattersRequest(item.name, item)] : []), [item])
  const itemQuery = useEstimatesMany(itemRequests, { enabled: search.view === 'questions' })
  const itemDetail = useVariable(search.view === 'questions' && item ? item.name : null).data
    ?.detail
  const itemLevels = useMemo(() => outcomeLevels(itemDetail), [itemDetail])
  // What the importance scale's ends mean: the first item's value labels
  // (the seven share one scale), waited for with the estimates so the
  // heading never grows a line over the chart.
  const scale = useVariable(search.view !== 'questions' ? (ranking[0]?.name ?? null) : null)

  const metaData = meta.data?.meta
  const rankingAll = useMemo(
    () =>
      rankingRows(
        rankingQuery.results.map((result) => result?.response),
        ranking,
      ),
    [rankingQuery.results, ranking],
  )
  const countryOrder = useMemo(
    () => (metaData ? matrixCountryOrder(rankingAll, metaData, matrixSort, dir) : []),
    [rankingAll, metaData, matrixSort, dir],
  )
  const rankingOrdered = useMemo(
    () => orderMatrixRows(rankingAll, countryOrder, ranking),
    [rankingAll, countryOrder, ranking],
  )
  const splitCountry = search.country ?? (metaData ? defaultSplitCountry(metaData) : undefined)
  const splitAll = useMemo(
    () =>
      rankingRows(
        splitQuery.results.map((result) => result?.response),
        ranking,
        splitCountry !== undefined ? [splitCountry] : [],
      ),
    [splitQuery.results, ranking, splitCountry],
  )
  // No split: the country's items, most important first.
  const countryItems = useMemo(
    () =>
      rankItems(
        rankingRows(
          rankingQuery.results.map((result) => result?.response),
          ranking,
          splitCountry !== undefined ? [splitCountry] : [],
        ),
      ),
    [rankingQuery.results, ranking, splitCountry],
  )
  const splitGroups = useMemo(
    () =>
      metaData
        ? sortSplitGroups(
            splitGroupOrder(splitAll, search.by, metaData),
            splitAll,
            search.by,
            splitSort,
            splitDir,
          )
        : [],
    [splitAll, search.by, metaData, splitSort, splitDir],
  )
  const splitOrdered = useMemo(
    () => orderMatrixRows(splitAll, splitGroups, ranking, search.by),
    [splitAll, splitGroups, ranking, search.by],
  )
  const itemRows = useMemo(() => {
    const response = itemQuery.results[0]?.response
    if (!response || !metaData) return []
    let rows = response.rows
    if (item?.default_stat === 'proportion') {
      const level = search.level ?? itemLevels[0]?.value ?? highestLevel(rows)
      if (level !== undefined) rows = rows.filter((row) => row.level === level)
    }
    return sortAtlasRows(rows, metaData, qdir)
  }, [itemQuery.results, metaData, item, search.level, qdir, itemLevels])

  if (meta.isPending || variables.isPending) {
    return (
      <section>
        <h2 className="visually-hidden">What Matters</h2>
        <PagePlaceholder label="Loading What Matters" />
      </section>
    )
  }
  if (meta.isError || variables.isError || !meta.data || !variables.data) {
    return (
      <section>
        <h2>What Matters</h2>
        <ErrorState apiReachable={boot.apiReachable} error={meta.error ?? variables.error} />
      </section>
    )
  }
  const served = meta.data.meta
  const demographics = served.breakdowns.filter((column) => column !== 'country_code')
  const countryName = (code: number) => groupValueLabel('country_code', code, served)
  const splitLabel = columnLabel(search.by, served)
  const itemOf = new Map(ranking.map((entry) => [entry.name, entry]))
  const itemName = (row: EstimateRow) => {
    const entry = itemOf.get(String(row.group['outcome']))
    return entry ? itemLabel(entry) : String(row.group['outcome'])
  }
  const first = ranking[0]
  // The scale, said once (the columns drop "Importance:").
  const range = first && first.min !== null && first.max !== null ? `${first.min}–${first.max}` : ''
  // The heading's two lines (ADR-0038): what was rated and how, then the
  // statistic and when. The title names the place, the labels the order.
  const importanceLead = first && (
    <LeadLine>{importanceLine(ranking.length, first, scale.data?.detail)}</LeadLine>
  )
  const importanceSubtitle = stateLine('Mean score', MIDYEAR_TITLE)
  // A picture stands alone: the whole state, in every subtitle's order
  // (H17) — statistic and scale · year · place · order.
  const importance = `How important${range ? `, ${range}` : ''}`
  const withinPlace = splitCountry !== undefined ? countryName(splitCountry) : undefined
  const countryItemsSubtitle = stateLine(
    importance,
    MIDYEAR_TITLE,
    withinPlace,
    'most important first',
  )
  // The lede names the items from the catalog, in column order.
  const things = ranking.length === 1 ? 'one thing is' : `${countWord(ranking.length)} things are`
  const csvFor = (response: EstimateResponse, name: ExportName): CsvExport => ({
    kind: 'client',
    onDownload: () =>
      downloadTextFile(exportFilename(name, 'csv'), responseToCsv(response, csvLabels(served))),
  })
  // What a download is called, in words (ADR-0016): the ranking, its
  // split for one country, or the single item.
  const rankingName: ExportName = {
    measure: 'What matters most',
    view: 'By country',
    waves: WAVE_CHIPS['MY'] ?? 'MY',
  }
  const splitName: ExportName = {
    ...rankingName,
    breakdown: columnLabel(search.by, served),
    ...(splitCountry !== undefined ? { country: countryName(splitCountry) } : {}),
  }
  const rankingResponse = withMeta(
    rankingOrdered,
    rankingQuery.results[0]?.response,
    served,
    ranking.map((entry) => entry.name).join(','),
    ['outcome', 'country_code'],
  )
  const countryItemsName: ExportName = {
    ...rankingName,
    ...(splitCountry !== undefined ? { country: countryName(splitCountry) } : {}),
  }
  const countryItemsResponse = withMeta(
    countryItems,
    rankingQuery.results[0]?.response,
    served,
    ranking.map((entry) => entry.name).join(','),
    ['outcome', 'country_code'],
  )
  const countryItemsValid = countryItems.filter((row) => row.estimate !== null)
  const mostImportant = countryItemsValid[0]
  const leastImportant = countryItemsValid[countryItemsValid.length - 1]
  const countryItemsSummary =
    mostImportant && leastImportant
      ? ` Most important: ${itemName(mostImportant)} ${formatEstimate(mostImportant.estimate, mostImportant.stat)}; least: ${itemName(leastImportant)} ${formatEstimate(leastImportant.estimate, leastImportant.stat)}.`
      : ' No estimates to show.'
  const splitResponse = withMeta(
    splitOrdered,
    splitQuery.results[0]?.response,
    served,
    ranking.map((entry) => entry.name).join(','),
    ['outcome', 'country_code', search.by],
  )
  const offline = (error: unknown) =>
    error instanceof NetworkError && !boot.apiReachable ? (
      <OfflineLine except="/what-matters" className={styles.hint} />
    ) : (
      <ErrorState apiReachable={boot.apiReachable} error={error} />
    )
  const itemStat: Stat = (item?.default_stat as Stat | undefined) ?? 'mean'
  const itemLevel = search.level ?? itemLevels[0]?.value
  const itemLevelLabel = itemLevels.find((level) => level.value === itemLevel)?.label
  const itemUnits = item
    ? itemStat === 'proportion'
      ? itemLevelLabel
        ? `share answering “${itemLevelLabel}”`
        : 'weighted share'
      : scaleSubtitle(item, itemStat, itemDetail)
    : null
  const itemSubtitle = item ? stateLine(itemUnits, MIDYEAR_TITLE) : ''
  // The whole state, for the picture and the chart's spoken summary.
  const itemFullSubtitle = item ? stateLine(itemSubtitle, orderPhrase(qdir)) : ''
  const itemResponse = itemQuery.results[0]?.response
  // The answer a share counts: in the chart's toolbar (`inline`), or in
  // the phone's options sheet (ADR-0029).
  const itemAnswer = (inline: boolean) =>
    itemStat === 'proportion' &&
    itemLevels.length > 0 && (
      <RadioRow
        legend="Showing % who said"
        name="item-level"
        inline={inline}
        wide={!inline}
        selectOnNarrow
        options={itemLevels.map((entry) => ({
          value: String(entry.value),
          label: entry.label,
        }))}
        value={String(itemLevel)}
        onChange={(value) => setSearch({ level: Number(value) })}
      />
    )

  return (
    <section>
      <h2 className="visually-hidden">What Matters</h2>
      <p className={styles.deck}>
        {/* What you can see, then what to do (F18); the count is the
            catalog's. */}
        <span className={styles.deckLong}>
          How important {things} to people — from being a good person to money — in a shorter survey
          between the two years. Start with a country&rsquo;s own ranking, or compare countries.
        </span>
        <span className={styles.deckShort}>
          How important {things} to people. Start with a country&rsquo;s own ranking.
        </span>
      </p>
      <div className={styles.controls}>
        <RadioRow
          legend="View"
          name="view"
          options={VIEW_OPTIONS}
          value={search.view}
          // "Within a country" opens on the country's own ranking (F16):
          // the tab writes by=none; a bare ?view=within keeps its default.
          onChange={(view) => setSearch(view === 'within' ? { view, by: NO_SPLIT } : { view })}
        />
      </div>
      <InvalidParamsNotice
        invalid={search.invalid}
        onDismiss={() =>
          void navigate(
            searchNavigation(
              whatMattersSearchParams({ ...search, invalid: undefined, invalidRaw: undefined }),
              { replace: true },
            ),
          )
        }
      />

      {search.view !== 'questions' && ranking.length === 0 && (
        <EmptyState title="No midyear questions in this release">
          <p>The catalog lists no midyear items to rank.</p>
        </EmptyState>
      )}

      {search.view === 'country' && ranking.length > 0 && (
        <>
          {rankingQuery.isPending || scale.isLoading ? (
            <LoadingBlock height={720} label="Loading estimates" />
          ) : rankingQuery.isError ? (
            offline(rankingQuery.error)
          ) : (
            <ChartFigure
              title="What matters most, by country"
              // A grid drawn in HTML: the CSV, no PNG (H13).
              picture={false}
              heading
              intro={importanceLead}
              subtitle={importanceSubtitle}
              interactive
              ariaLabel={`${summarizeCells(
                rankingOrdered,
                (row) => `${countryName(Number(row.group['country_code']))}, ${itemName(row)}`,
                `How important people rate ${count(ranking.length, 'item')} in each of ${count(countryOrder.length, 'country', 'countries')}, as a matrix: a row per country, a column per item, ${MIDYEAR_TITLE}.`,
              )} ${CSV_SENTENCE}`}
              csv={csvFor(rankingResponse, rankingName)}
              exportName={rankingName}
              isRefreshing={rankingQuery.isPlaceholderData}
            >
              <ImportanceMatrix
                label="What matters most, by country"
                rows={rankingAll}
                items={ranking}
                rowColumn="country_code"
                rowOrder={countryOrder}
                corner="Country"
                served={served}
                columnWidth={columnWidth}
                narrowMatrix={narrow}
                sort={{ column: matrixSort, dir }}
                onSort={sortMatrix}
              />
            </ChartFigure>
          )}
        </>
      )}

      {search.view === 'within' && ranking.length > 0 && (
        <>
          {/* The question bar (ADR-0029): where, then how it is split. */}
          <div className={styles.questionBar} data-bar="question">
            <SelectField
              label="Country"
              value={splitCountry ?? ''}
              onChange={(event) => {
                const code = Number(event.target.value)
                setSearch({ country: code === defaultSplitCountry(served) ? undefined : code })
              }}
            >
              {[...served.countries]
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((country) => (
                  <option key={country.code} value={country.code}>
                    {country.name}
                  </option>
                ))}
            </SelectField>
            <SelectField
              label="Split by"
              value={search.by}
              // A reversed age order says nothing about another split; an
              // item's order stays.
              onChange={(event) =>
                setSearch({
                  by: event.target.value,
                  ...(splitSort === undefined ? { gsort: undefined, gdir: undefined } : {}),
                })
              }
            >
              <option value={NO_SPLIT}>Nothing — one ranked list</option>
              {demographics.map((column) => (
                <option key={column} value={column}>
                  {columnLabel(column, served)}
                </option>
              ))}
            </SelectField>
          </div>
          {noSplit ? (
            rankingQuery.isPending || scale.isLoading ? (
              <LoadingBlock height={360} label="Loading estimates" />
            ) : rankingQuery.isError ? (
              offline(rankingQuery.error)
            ) : (
              splitCountry !== undefined &&
              first && (
                <ChartFigure
                  title={`${countryName(splitCountry)}: what matters most`}
                  heading
                  intro={importanceLead}
                  subtitle={importanceSubtitle}
                  pictureSubtitle={countryItemsSubtitle}
                  ariaLabel={`${countryName(splitCountry)}: how important people rate ${count(ranking.length, 'item')}, most important first, ${MIDYEAR_TITLE}.${countryItemsSummary}`}
                  chartKey={
                    <ChartKey
                      mark="dot"
                      label="mean"
                      color={outcomeColor(first.name)}
                      ciLevel={keyCiLevel(countryItems)}
                      thinBelow={keyThinBelow(countryItems, served.suppression)}
                    />
                  }
                  // The value's label over its column, as on every dot plot
                  // (G18); the ranking's order is fixed, so not a button.
                  sortHead={<SortHead names="What matters" value="Mean" dir="desc" />}
                  csv={csvFor(countryItemsResponse, countryItemsName)}
                  exportName={countryItemsName}
                  isRefreshing={rankingQuery.isPlaceholderData}
                  interactive
                >
                  <RankedBar
                    rows={countryItems}
                    meta={served}
                    responseMeta={countryItemsResponse.meta}
                    variable={first}
                    color={outcomeColor(first.name)}
                    labelOf={itemName}
                    fitLabels
                  />
                </ChartFigure>
              )
            )
          ) : splitQuery.isPending || scale.isLoading ? (
            <LoadingBlock height={520} label="Loading estimates" />
          ) : splitQuery.isError ? (
            offline(splitQuery.error)
          ) : (
            splitCountry !== undefined && (
              <ChartFigure
                title={`${countryName(splitCountry)} by ${splitLabel.toLowerCase()}`}
                picture={false}
                // A labelled group, not an image: its labels are sort
                // buttons, as the matrix's (ADR-0026).
                interactive
                heading
                intro={importanceLead}
                subtitle={importanceSubtitle}
                ariaLabel={`${summarizeCells(
                  splitOrdered,
                  (row) =>
                    `${groupValueLabel(search.by, row.group[search.by] ?? null, served)}, ${itemName(row)}`,
                  `${countryName(splitCountry)}: how important people rate ${count(ranking.length, 'item')}, as a matrix: a row per ${splitLabel.toLowerCase()}, a column per item, ${MIDYEAR_TITLE}.`,
                )} ${CSV_SENTENCE}`}
                csv={csvFor(splitResponse, splitName)}
                exportName={splitName}
                isRefreshing={splitQuery.isPlaceholderData}
              >
                <ImportanceMatrix
                  label={`${countryName(splitCountry)} by ${splitLabel.toLowerCase()}`}
                  rows={splitAll}
                  items={ranking}
                  rowColumn={search.by}
                  rowOrder={splitGroups}
                  corner={splitLabel}
                  served={served}
                  columnWidth={columnWidth}
                  narrowMatrix={narrow}
                  sort={splitSort !== undefined ? { column: splitSort, dir: splitDir } : undefined}
                  onSort={sortSplit}
                  cornerSort={{
                    dir: splitSort === undefined ? splitDir : undefined,
                    onSort: () => sortSplit(),
                  }}
                />
              </ChartFigure>
            )
          )}
        </>
      )}

      {search.view === 'questions' && (!item || chartable.length === 0) && (
        <EmptyState title="No other midyear questions in this release">
          <p>The catalog lists no other midyear items to chart.</p>
        </EmptyState>
      )}

      {search.view === 'questions' && chartable.length > 0 && item && (
        <>
          {/* The question bar (ADR-0029): this view's question. */}
          <div className={styles.questionBar} data-bar="question">
            <QuestionPicker
              variant="field"
              label="Question"
              variables={chartable}
              wave="MY"
              value={item.name}
              onPick={(name) => setSearch({ item: name, level: undefined })}
            />
          </div>
          {narrow && itemStat === 'proportion' && itemLevels.length > 0 && (
            <OptionsSheet
              summary={stateLine(`Share answering “${itemLevelLabel ?? '…'}”`, orderPhrase(qdir))}
            >
              {itemAnswer(false)}
            </OptionsSheet>
          )}
          {itemQuery.isPending ? (
            <LoadingBlock height={420} label="Loading estimates" />
          ) : itemQuery.isError ? (
            offline(itemQuery.error)
          ) : itemResponse ? (
            <ChartFigure
              title={item.display_name}
              heading
              subtitle={itemSubtitle}
              pictureSubtitle={itemFullSubtitle}
              ariaLabel={summarizeExtremes(
                itemRows,
                served,
                `${item.display_name} (${itemFullSubtitle}) by country.`,
              )}
              intro={itemDetail && <WordingPanel detail={itemDetail} lead />}
              toolbar={narrow ? undefined : itemAnswer(true)}
              sortHead={
                // The order is the value label's (ADR-0029), on `qdir`.
                <SortHead
                  names="Country"
                  value={itemStat === 'proportion' ? 'Share' : 'Mean'}
                  dir={qdir}
                  onToggle={() => setSearch({ qdir: reversed(qdir) })}
                />
              }
              chartKey={
                <ChartKey
                  mark={itemStat === 'proportion' ? 'bar' : 'dot'}
                  label={itemStat === 'proportion' ? 'share' : 'mean'}
                  color={outcomeColor(item.name)}
                  ciLevel={keyCiLevel(itemRows)}
                  thinBelow={keyThinBelow(itemRows, served.suppression)}
                />
              }
              csv={csvFor(
                { ...itemResponse, rows: itemRows },
                { ...rankingName, measure: item.display_name },
              )}
              exportName={{ ...rankingName, measure: item.display_name }}
              isRefreshing={itemQuery.isPlaceholderData}
              interactive
            >
              <RankedBar
                rows={itemRows}
                meta={served}
                responseMeta={itemResponse.meta}
                variable={item}
                color={outcomeColor(item.name)}
                levelLabel={itemLevelLabel}
              />
            </ChartFigure>
          ) : null}
        </>
      )}
    </section>
  )
}

/** A native select under its label — the stacked layout of RadioRow's
 * legend, for every select on this page. */
function SelectField({
  label,
  value,
  onChange,
  children,
}: {
  label: string
  value: string | number
  onChange: (event: ChangeEvent<HTMLSelectElement>) => void
  children: ReactNode
}) {
  return (
    <label className={styles.field}>
      <span className={styles.fieldLabel}>{label}</span>
      <select value={value} onChange={onChange}>
        {children}
      </select>
    </label>
  )
}

/** "1 item", "7 items". */
function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`
}

/** The matrix's key, in its caption's place: the seven ramp steps, the
 * tokens themselves, with the number where each begins under it — equal
 * counts of cells, one scale for every column (ADR-0031). */
function TintLegend({
  steps,
  thinBelow,
}: {
  steps: Pick<NonNullable<ReturnType<typeof matrixSteps>>, 'lo' | 'hi' | 'cuts'> | undefined
  thinBelow?: number
}) {
  const edges = steps ? [steps.lo, ...steps.cuts, steps.hi] : []
  return (
    <span className={styles.legend}>
      <span className={styles.legendKey}>
        Lower
        <span className={styles.stepKey} aria-hidden="true">
          <span className={styles.ramp}>
            {SEQUENTIAL_RAMP.map((token) => (
              <span key={token} style={{ background: token }} />
            ))}
          </span>
          <span className={styles.stepTicks}>
            {edges.map((edge, index) => (
              <span key={index}>{edge.toFixed(1)}</span>
            ))}
          </span>
        </span>
        Higher
      </span>
      {steps && (
        <span className="visually-hidden">
          , from {steps.lo.toFixed(1)} to {steps.hi.toFixed(1)}
        </span>
      )}
      {thinBelow !== undefined && (
        <>
          {'\u00a0· '}
          <span className={styles.legendThin}>* {thinKey(thinBelow)}</span>
        </>
      )}
    </span>
  )
}

/** Rows × the importance items — countries, or one country's groups —
 * each cell the weighted mean, tinted on one range across every cell
 * shown (ADR-0030; the key gives its ends), the interval in its hover card;
 * every column one width, its short label wrapping over it; the first
 * column stays put while a phone scrolls the rest. */
function ImportanceMatrix({
  label,
  rows,
  items,
  rowColumn,
  rowOrder,
  corner,
  served,
  columnWidth,
  narrowMatrix = false,
  sort,
  onSort,
  cornerSort,
}: {
  /** The grid's name: its chart's title (H16), not its key's words. */
  label: string
  rows: readonly EstimateRow[]
  items: readonly VariableSummary[]
  /** The group column a row stands for, and its values in row order. */
  rowColumn: string
  rowOrder: readonly (string | number)[]
  corner: string
  served: Meta
  columnWidth: number
  /** A phone: columns at their narrowest, the box scrolling; elsewhere
   * they share the page column (F2). */
  narrowMatrix?: boolean
  /** The item the rows are ordered by (none: the rows' own order). */
  sort?: { column: string; dir: SortDir }
  /** The labels are sort buttons. */
  onSort: (column: string) => void
  /** The corner's too: back to the rows' own order (the split's groups;
   * countries have none, ADR-0029). */
  cornerSort?: { dir: SortDir | undefined; onSort: () => void }
}) {
  const cells = new Map<string, EstimateRow>()
  for (const row of rows)
    cells.set(`${String(row.group['outcome'])}:${String(row.group[rowColumn])}`, row)
  // One scale for the whole matrix, over the rows on screen (F2): a
  // shade is the same number in every column.
  const shown = new Set<unknown>(rowOrder)
  const onScreen = rows.filter((row) => shown.has(row.group[rowColumn]))
  const steps = matrixSteps(onScreen)
  const tint = steps ? (value: number) => SEQUENTIAL_RAMP[steps.step(value)] as string : undefined
  return (
    <HeatTable
      caption={<TintLegend steps={steps} thinBelow={keyThinBelow(onScreen, served.suppression)} />}
      label={label}
      corner={corner}
      rows={rowOrder.map((value) => ({
        key: String(value),
        label: groupValueLabel(rowColumn, value, served),
      }))}
      columns={items.map((item) => ({ key: item.name, label: itemLabel(item) }))}
      columnWidth={columnWidth}
      fill={!narrowMatrix}
      sort={sort}
      onSort={onSort}
      cornerSort={cornerSort}
      cellAt={(row, column) => {
        const cell = cells.get(`${column.key}:${row.key}`)
        if (!cell) return undefined
        return {
          text: starValue(formatEstimate(cell.estimate, cell.stat), cell),
          title: tipText(cell, `${row.label} · ${column.label}`, {
            range: items.find((item) => item.name === column.key),
          }),
          tint: cell.estimate === null || !tint ? 'transparent' : tint(cell.estimate),
          // Few people behind it (ADR-0031): the dashed inner outline.
          flagged: isThin(cell),
          hidden: isThin(cell) ? `, ${THIN_LINE.toLowerCase()}` : undefined,
        }
      }}
    />
  )
}
