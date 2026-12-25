// Atlas (§2.5): pick a measure, see its 2024 answers (the one year the
// page shows — ADR-0037) as ranked dots/bars or the distribution — CI on
// every value, n in the CSV, the question on the page, the URL carrying
// all of it. Statistics come from
// the server; this view only chooses, filters and renders.

import { Link, getRouteApi } from '@tanstack/react-router'
import { useMemo, type ReactNode } from 'react'
import { useEstimates } from '../api/estimates'
import { NetworkError } from '../api/errors'
import { useBootStatus, useHealth, useMeta } from '../api/meta'
import { isWave, type Stat, type VariableSummary } from '../api/types'
import { useVariable, useVariables } from '../api/variables'
import { ChartFigure, type CsvExport } from '../charts/ChartFigure'
import { ChartKey } from '../charts/ChartKey'
import { SortHead } from '../charts/SortHead'
import { Histogram } from '../charts/Histogram'
import { RankedBar } from '../charts/RankedBar'
import { MAX_ANSWERS, StackedShares } from '../charts/StackedShares'
import { CSV_SENTENCE, summarizeDistribution, summarizeExtremes } from '../charts/summary'
import { outcomeColor } from '../charts/theme'
import { EmptyState } from '../components/EmptyState'
import { ErrorState } from '../components/ErrorState'
import { PagePlaceholder } from '../components/PagePlaceholder'
import { LoadingBlock } from '../components/Loading'
import { InvalidParamsNotice, StatusNotice } from '../components/Notice'
import { OfflineLine } from '../components/StillWorks'
import { WordingPanel } from '../components/WordingPanel'
import { CountryFilter } from '../components/controls/CountryFilter'
import { OptionsSheet } from '../components/controls/OptionsSheet'
import { QuestionPicker } from '../components/controls/QuestionPicker'
import { RadioRow, type RadioOption } from '../components/controls/RadioRow'
import { csvLabels, downloadTextFile, responseToCsv } from '../export/csv'
import { exportFilename, type ExportName } from '../export/filename'
import { formatCount } from '../format'
import { defaultLevel, groupValueLabel, outcomeLevels, scaleSubtitle } from '../labels'
import { DEFAULT_DIR, reversed, sortAtlasRows } from '../sortRows'
import { searchNavigation } from '../state/navigate'
import { ATLAS_WAVE, atlasRequest, atlasSearchParams, type AtlasSearch } from '../state/search'
import { NARROW_VIEWPORT, useMediaQuery } from '../useMediaQuery'
import { WAVE_NAMES, WAVE_TITLES } from '../waves'
import styles from './AtlasView.module.css'
import {
  countOf,
  countriesPhrase,
  keyCiLevel,
  keyThinBelow,
  noAnswers,
  noAnswersLine,
  orderPhrase,
  stateLine,
  updatedLine,
} from './viewState'

const route = getRouteApi('/')

/** The page's one year, in words. */
const YEAR = WAVE_TITLES[ATLAS_WAVE] ?? ATLAS_WAVE

const askedThisYear = (variable: VariableSummary): boolean =>
  variable.waves_available.includes(ATLAS_WAVE)

export function AtlasView() {
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const meta = useMeta()
  const health = useHealth()
  const boot = useBootStatus()
  const variables = useVariables()
  const variable = variables.data?.byName[search.outcome]
  const chartable = variable !== undefined && variable.servable
  const detailQuery = useVariable(chartable ? search.outcome : null)
  const detail = detailQuery.data?.detail

  const setSearch = (patch: Partial<AtlasSearch>) => {
    void navigate(searchNavigation(atlasSearchParams({ ...search, ...patch })))
  }

  const metaForSort = meta.data?.meta
  const dir = search.dir ?? DEFAULT_DIR
  const narrow = useMediaQuery(NARROW_VIEWPORT)
  const isCategorical = variable?.default_stat === 'proportion'
  const levels = useMemo(() => outcomeLevels(detail), [detail])
  // A categorical question's every answer, as stacked bars (ADR-0025):
  // offered where the ramp tells its answers apart (still loading its
  // answers counts — the chart waits for them); otherwise a link's
  // `stat=distribution` shows the share view.
  const answersAvailable =
    isCategorical && (detail === undefined || (levels.length >= 2 && levels.length <= MAX_ANSWERS))
  // A median is the live service's alone: while it is down (or has no
  // data) a median link shows the mean, and says why (F13) — no fault of
  // the link's. Still deciding (health pending) keeps the link's ask.
  const liveDown = health.isError || (health.isSuccess && health.data.data !== 'ok')
  // The first check failed and its retry is pending (H6): Median's reason
  // may be about to show, so its line is held from now — the chart drawn
  // meanwhile never moves down for it.
  const liveDoubtful = health.isPending && health.failureCount > 0
  const medianOffline = search.stat === 'quantile' && liveDown
  const defaultStat = (variable?.default_stat as Stat | undefined) ?? 'mean'
  const requested: Stat = medianOffline ? defaultStat : (search.stat ?? defaultStat)
  const stat: Stat =
    isCategorical && requested === 'distribution' && !answersAvailable ? 'proportion' : requested
  const allAnswers = isCategorical && stat === 'distribution'
  const activeLevel = search.level ?? defaultLevel(detail)
  const levelLabel = levels.find((entry) => entry.value === activeLevel)?.label
  // A derived score's distribution bins arrive as its value labels
  // ("0–1" … "9–10", the server's rule — ADR-0015); an item's answer
  // codes wear their own labels in the hover cards (ADR-0016).
  const binLabel = (level: number) => levels.find((entry) => entry.value === level)?.label
  const derivedBins = variable?.is_derived && levels.length > 0

  // A link's question not asked in 2024 has nothing to show here: the
  // page says so — no request for a year it lacks.
  const yearAsked = chartable && askedThisYear(variable)
  const request = yearAsked
    ? atlasRequest(medianOffline ? { ...search, stat: undefined } : search, variable)
    : null
  const estimates = useEstimates(request)
  const response = estimates.data?.response
  // A numeric question's Distribution shows four countries at most. With
  // none chosen it is never a dead end (F9): the first four in the value
  // order the chart's other views use — the server's estimates of the
  // default statistic, ordered as the Atlas orders them.
  const firstFourNeeded = stat === 'distribution' && !allAnswers && search.countries.length === 0
  // The panels follow that value order too, chosen countries included —
  // never A–Z (G10).
  const numericDistribution = stat === 'distribution' && !allAnswers
  const orderEstimates = useEstimates(
    yearAsked && numericDistribution ? atlasRequest({ outcome: search.outcome }, variable) : null,
  )
  const orderRows = orderEstimates.data?.response.rows
  const valueOrder = useMemo(
    () =>
      orderRows && metaForSort
        ? sortAtlasRows(orderRows, metaForSort, dir).map((row) => Number(row.group['country_code']))
        : [],
    [orderRows, metaForSort, dir],
  )
  const distributionCountries = useMemo(() => {
    if (!search.countries.length) return valueOrder.slice(0, 4)
    const at = (code: number) => {
      const index = valueOrder.indexOf(code)
      return index === -1 ? Number.MAX_SAFE_INTEGER : index
    }
    return [...search.countries].sort((a, b) => at(a) - at(b)).slice(0, 4)
  }, [search.countries, valueOrder])
  const firstFour = distributionCountries

  const displayRows = useMemo(() => {
    if (!response) return []
    let rows = response.rows
    if (allAnswers) {
      // Every answer for every country shown, countries in the order of
      // the chosen answer's share, answers in code order.
      if (search.countries.length) {
        rows = rows.filter((row) => search.countries.includes(Number(row.group['country_code'])))
      }
      const level = search.level ?? defaultLevel(detail, rows)
      const ordered = metaForSort
        ? sortAtlasRows(
            rows.filter((row) => row.level === level),
            metaForSort,
            dir,
          )
        : []
      const rank = new Map(ordered.map((row, index) => [row.group['country_code'], index]))
      const at = (row: (typeof rows)[number]) =>
        rank.get(row.group['country_code']) ?? Number.MAX_SAFE_INTEGER
      return rows
        .filter((row) => row.level !== null && row.level !== undefined)
        .sort((a, b) => at(a) - at(b) || (a.level ?? 0) - (b.level ?? 0))
    }
    if (stat === 'proportion') {
      const level = search.level ?? defaultLevel(detail, rows)
      if (level !== undefined) rows = rows.filter((row) => row.level === level)
    }
    if (stat === 'distribution') {
      const order = new Map(distributionCountries.map((code, index) => [code, index]))
      const at = (row: (typeof rows)[number]) =>
        order.get(Number(row.group['country_code'])) ?? Number.MAX_SAFE_INTEGER
      return rows
        .filter((row) => order.has(Number(row.group['country_code'])))
        .sort((a, b) => at(a) - at(b) || (a.level ?? 0) - (b.level ?? 0))
    }
    if (search.countries.length) {
      rows = rows.filter((row) => search.countries.includes(Number(row.group['country_code'])))
    }
    // One ordering for the chart and the CSV (items 5/13).
    if (!metaForSort) return rows
    return sortAtlasRows(rows, metaForSort, dir)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [response, stat, allAnswers, activeLevel, search.countries, metaForSort, dir, firstFour])
  // The distribution's panels as drawn: its countries that have rows.
  const drawnCountries = distributionCountries.filter((code) =>
    displayRows.some((row) => Number(row.group['country_code']) === code),
  )
  const countryOrder = useMemo(
    () =>
      metaForSort && allAnswers
        ? [
            ...new Set(
              displayRows.map((row) =>
                groupValueLabel('country_code', row.group['country_code'] ?? null, metaForSort),
              ),
            ),
          ]
        : [],
    [displayRows, metaForSort, allAnswers],
  )

  if (meta.isPending || variables.isPending) {
    return (
      <section>
        <h2 className="visually-hidden">Atlas</h2>
        <PagePlaceholder label="Loading the Atlas" />
      </section>
    )
  }
  if (meta.isError || variables.isError || !meta.data || !variables.data) {
    return (
      <section>
        <h2>Atlas</h2>
        <ErrorState apiReachable={boot.apiReachable} error={meta.error ?? variables.error} />
      </section>
    )
  }

  const handlePick = ({ outcome }: { outcome: string }) => {
    setSearch({
      outcome,
      topic: undefined,
      stat: undefined,
      level: undefined,
      invalid: undefined,
      invalidRaw: undefined,
    })
  }

  const countryCount = meta.data.meta.countries.length
  // The questions the page can show: those asked in 2024 — and a link's
  // own, so the button names it.
  const questions = variables.data.list.filter(
    (candidate) => askedThisYear(candidate) || candidate.name === search.outcome,
  )
  // An old link to a year the page no longer shows, its only fault.
  const otherYearAsked = search.invalid?.length === 1 && isWave(search.invalidRaw?.['wave'])
  // The year a question the page can't show was asked, for Segments.
  const otherYear = variable?.waves_available[0]

  const statOptions: RadioOption<string>[] | null =
    variable && variable.scale_type === 'scale_0_10'
      ? [
          { value: 'default', label: 'Mean' },
          { value: 'distribution', label: 'Distribution' },
          { value: 'quantile', label: 'Median', disabled: liveDown },
        ]
      : variable && variable.scale_type === 'count'
        ? [
            { value: 'default', label: 'Mean' },
            { value: 'quantile', label: 'Median', disabled: liveDown },
          ]
        : answersAvailable
          ? [
              { value: 'default', label: 'Share' },
              { value: 'distribution', label: 'Distribution' },
            ]
          : null

  // The title is the measure alone; the year rides last in the
  // subtitle, which therefore always shows (§7).
  const title = variable?.display_name ?? search.outcome
  const subtitleBase =
    stat === 'proportion'
      ? levelLabel
        ? `share answering “${levelLabel}”`
        : undefined
      : allAnswers
        ? 'share giving each answer'
        : stat === 'distribution'
          ? // The statistic first, as every subtitle has it (H17).
            'share of people at each answer'
          : variable
            ? scaleSubtitle(variable, stat, detail)
            : undefined
  // The state, in the controls' words (ADR-0029): the year, the
  // countries, the order.
  const ordered = stat !== 'distribution' || allAnswers
  const orderState =
    allAnswers && levelLabel ? `by “${levelLabel}”, ${orderPhrase(dir)}` : orderPhrase(dir)
  const fourWord = `the four with the ${dir === 'asc' ? 'lowest' : 'highest'} mean`
  const countriesState = firstFourNeeded
    ? fourWord
    : countriesPhrase(search.countries.length, countryCount)
  const subtitle = stateLine(subtitleBase, YEAR, countriesState, ordered && orderState)
  // On a phone the summary line says the countries and the order (G3).
  const narrowSubtitle = stateLine(subtitleBase, YEAR)
  // The distribution's four countries, said in the header (ADR-0024: no
  // line under the chart).
  const distributionHint =
    stat !== 'distribution' || allAnswers
      ? undefined
      : firstFourNeeded
        ? `Showing ${fourWord} — choose others with Countries.`
        : search.countries.length > 4
          ? `Showing the four of the countries chosen with the ${dir === 'asc' ? 'lowest' : 'highest'} mean.`
          : undefined
  // The chart's key, in its header: the mark, and its interval when the
  // marks carry one.
  const chartKey =
    stat === 'distribution' && !allAnswers ? (
      <ChartKey
        mark="bar"
        label="share of people"
        color={variable ? outcomeColor(variable.name) : undefined}
        ciLevel={keyCiLevel(displayRows)}
        thinBelow={keyThinBelow(displayRows, meta.data.meta.suppression)}
      />
    ) : allAnswers ? undefined : (
      <ChartKey
        mark={stat === 'proportion' ? 'bar' : 'dot'}
        label={stat === 'proportion' ? 'share' : stat === 'quantile' ? 'median' : 'mean'}
        color={variable ? outcomeColor(variable.name) : undefined}
        ciLevel={keyCiLevel(displayRows)}
        thinBelow={keyThinBelow(displayRows, meta.data.meta.suppression)}
      />
    )

  // What a download is called, in words (ADR-0016); the server names its
  // CSV the same way.
  const exportName: ExportName = {
    measure: title,
    view: 'By country',
    waves: YEAR,
  }
  // The CSV is the chart's own rows (G8): the countries chosen, in the
  // chart's order, each code followed by its words — whichever tier
  // answered.
  const csv: CsvExport | undefined =
    request === null || !response
      ? undefined
      : {
          kind: 'client',
          onDownload: () =>
            downloadTextFile(
              exportFilename(exportName, 'csv'),
              responseToCsv({ ...response, rows: displayRows }, csvLabels(meta.data.meta)),
            ),
        }

  // Statistic, Order, Countries and Answer level fold into a
  // disclosure under 40rem (§8); the question stays visible, so the
  // chart starts within the first phone screen.
  const countryFilter = (
    <CountryFilter
      countries={meta.data.meta.countries}
      selected={search.countries}
      onChange={(countries) => setSearch({ countries })}
    />
  )
  // How the chart is drawn, in its header's toolbar (ADR-0029).
  // In the toolbar (`inline`), or — on a phone — in the options sheet,
  // full width with the Countries between them (ADR-0029).
  const chartControls = (inline: boolean, countries?: ReactNode) => (
    <>
      {statOptions && (
        <RadioRow
          legend="Show"
          name="stat"
          inline={inline}
          options={statOptions}
          value={medianOffline ? 'default' : (search.stat ?? 'default')}
          onChange={(value) =>
            setSearch({ stat: value === 'default' ? undefined : (value as Stat) })
          }
          note={
            statOptions.some((option) => option.disabled)
              ? 'Median — needs the live data service.'
              : liveDoubtful
                ? '\u00a0'
                : undefined
          }
        />
      )}
      {countries}
      {isCategorical && levels.length > 0 && (
        <RadioRow
          legend={allAnswers ? 'Ordered by % who said' : 'Showing % who said'}
          name="level"
          inline={inline}
          wide={!inline}
          selectOnNarrow
          options={levels.map((entry) => ({ value: String(entry.value), label: entry.label }))}
          value={String(activeLevel)}
          onChange={(value) => setSearch({ level: Number(value) })}
        />
      )}
    </>
  )
  // The phone's line: how the chart is drawn, in the controls' words.
  const showWord =
    stat === 'proportion'
      ? 'Share'
      : stat === 'quantile'
        ? 'Median'
        : stat === 'distribution'
          ? 'Distribution'
          : 'Mean'
  const phoneSummary = stateLine(showWord, countriesState, ordered && orderPhrase(dir))
  // The order is the value label's (ADR-0029): a click reverses it, and
  // writes `dir` as the Order buttons did.
  const sortHead = ordered && (
    <SortHead
      names="Country"
      value={
        stat === 'proportion' || allAnswers ? 'Share' : stat === 'quantile' ? 'Median' : 'Mean'
      }
      dir={dir}
      onToggle={() => setSearch({ dir: reversed(dir) })}
    />
  )

  return (
    <section>
      <h2 className="visually-hidden">Atlas</h2>
      <p className={styles.deck}>
        {/* What you can see, then what to do (F18). */}
        <span className={styles.deckLong}>
          How people in{' '}
          <span className={styles.deckCount}>{formatCount(countryCount)} countries</span> rated
          their own lives in {YEAR}, from the Global Flourishing Study. Choose a question to compare
          countries.
        </span>
        <span className={styles.deckShort}>
          How people in{' '}
          <span className={styles.deckCount}>{formatCount(countryCount)} countries</span> rated
          their own lives in {YEAR}. Choose a question to compare them.
        </span>
      </p>
      <InvalidParamsNotice
        // With no answers this year, the page's own words say it.
        invalid={otherYearAsked && chartable && !yearAsked ? undefined : search.invalid}
        message={
          otherYearAsked
            ? `This page shows ${YEAR} answers only; the link asked for another year.`
            : undefined
        }
        onDismiss={() => {
          void navigate(
            searchNavigation(
              atlasSearchParams({ ...search, invalid: undefined, invalidRaw: undefined }),
              { replace: true },
            ),
          )
        }}
      />
      {medianOffline && (
        <StatusNotice>
          The live data service is offline, so medians can&rsquo;t be shown right now — showing the
          mean.
        </StatusNotice>
      )}
      {/* The question bar (ADR-0029): what, then where. */}
      <div className={styles.questionBar} data-bar="question">
        <QuestionPicker
          variant="field"
          label="Question"
          variables={questions}
          wave={ATLAS_WAVE}
          unavailable={(candidate) =>
            askedThisYear(candidate) ? undefined : `Not asked in ${YEAR}`
          }
          noMatchNote={`This page lists the questions asked in ${YEAR}; Segments has the other years too.`}
          value={search.outcome}
          topic={search.topic}
          onPick={(outcome) => handlePick({ outcome })}
        />
        {!narrow && countryFilter}
      </div>
      {narrow && yearAsked && (
        <OptionsSheet summary={phoneSummary}>
          {chartControls(
            false,
            <CountryFilter
              variant="panel"
              countries={meta.data.meta.countries}
              selected={search.countries}
              onChange={(countries) => setSearch({ countries })}
            />,
          )}
        </OptionsSheet>
      )}

      {!chartable ? (
        // No measure is selected — the state of the data service is
        // irrelevant when nothing has been asked for (F4).
        <EmptyState title="Choose a measure to begin">
          <p>
            {variable === undefined
              ? `The link asked for “${search.outcome}”, which isn't in this release's codebook — `
              : `“${search.outcome}” can't be charted (its codebook entry says why) — `}
            pick a topic and measure above, or search all the measures.
          </p>
        </EmptyState>
      ) : !yearAsked ? (
        <EmptyState title={`No ${YEAR} answers for “${title}”`}>
          <p>
            This page shows {YEAR} answers only.{' '}
            {otherYear === undefined ? (
              'Choose another question above.'
            ) : (
              <>
                <Link to="/segments" search={{ outcome: search.outcome, wave: otherYear } as never}>
                  See its answers from {WAVE_NAMES[otherYear] ?? otherYear} on Segments
                </Link>
                , or choose another question above.
              </>
            )}
          </p>
        </EmptyState>
      ) : (
        <>
          {estimates.isPending || (firstFourNeeded && orderEstimates.isPending) ? (
            <LoadingBlock height={420} label="Loading estimates" />
          ) : estimates.isError ? (
            // No chart, no header: its controls stay reachable here, so a
            // failed statistic can be changed back.
            <>
              {!narrow && <div className={styles.controls}>{chartControls(true)}</div>}
              {estimates.error instanceof NetworkError && !boot.apiReachable ? (
                <OfflineLine except="/" className={styles.hint} />
              ) : (
                <ErrorState apiReachable={boot.apiReachable} error={estimates.error} />
              )}
            </>
          ) : response && variable && noAnswers(search.countries, displayRows) ? (
            <EmptyState
              title={noAnswersLine(
                search.countries.map((code) =>
                  groupValueLabel('country_code', code, meta.data.meta),
                ),
              )}
            >
              <p>Choose other countries with Countries{narrow ? ' in Options' : ''}.</p>
            </EmptyState>
          ) : response && variable ? (
            <>
              <p role="status" className="visually-hidden">
                {updatedLine(
                  title,
                  subtitle,
                  countOf(
                    allAnswers
                      ? countryOrder.length
                      : stat === 'distribution'
                        ? drawnCountries.length
                        : displayRows.length,
                    'countries',
                  ),
                )}
              </p>
              <ChartFigure
                title={title}
                subtitle={subtitle}
                narrowSubtitle={narrowSubtitle}
                ariaLabel={
                  allAnswers
                    ? `${summarizeExtremes(
                        displayRows.filter((row) => row.level === activeLevel),
                        meta.data.meta,
                        `${title}: the share giving each of ${levels.length} answers (${levels.map((entry) => entry.label).join(', ')}) in each of ${countryOrder.length} countries, ${YEAR}. Answering “${levelLabel ?? activeLevel}”:`,
                      )} ${CSV_SENTENCE}`
                    : stat === 'distribution'
                      ? // The four countries drawn, in their order, with
                        // their served means (H1) — never "No estimates".
                        summarizeDistribution(
                          `${title} (${subtitle}): the share of people giving each answer${variable.min !== null && variable.max !== null ? `, ${variable.min} to ${variable.max}` : ''}, one panel per country.`,
                          drawnCountries.map((code) =>
                            groupValueLabel('country_code', code, meta.data.meta),
                          ),
                          drawnCountries.map((code) =>
                            orderRows?.find((row) => Number(row.group['country_code']) === code),
                          ),
                        )
                      : summarizeExtremes(
                          displayRows,
                          meta.data.meta,
                          `${title}${subtitle ? ` (${subtitle})` : ''} by country.`,
                        )
                }
                intro={
                  detail && (
                    <div className={styles.wording}>
                      <WordingPanel detail={detail} />
                    </div>
                  )
                }
                toolbar={narrow ? undefined : chartControls(true)}
                chartKey={chartKey}
                hint={distributionHint}
                sortHead={sortHead}
                csv={csv}
                exportName={exportName}
                isRefreshing={estimates.isPlaceholderData}
                // The ranked chart's rows are read by keyboard (ADR-0032).
                interactive={!allAnswers && stat !== 'distribution'}
              >
                {allAnswers ? (
                  levels.length > 0 ? (
                    <StackedShares
                      rows={displayRows}
                      meta={meta.data.meta}
                      answers={levels}
                      polarity={variable.polarity}
                      countryOrder={countryOrder}
                      sortedBy={activeLevel}
                    />
                  ) : (
                    <LoadingBlock height={420} label="Loading the answers" />
                  )
                ) : stat === 'distribution' ? (
                  <>
                    <Histogram
                      rows={displayRows}
                      meta={meta.data.meta}
                      responseMeta={response.meta}
                      variable={variable}
                      color={outcomeColor(variable.name)}
                      {...(derivedBins
                        ? {
                            levels: levels.map((entry) => entry.value),
                            levelLabel: (level: number) => binLabel(level) ?? String(level),
                            xLabel: `Score (${variable.min ?? 0}–${variable.max ?? 10}), 1-point bins`,
                          }
                        : {})}
                    />
                  </>
                ) : (
                  <RankedBar
                    rows={displayRows}
                    meta={meta.data.meta}
                    responseMeta={response.meta}
                    variable={variable}
                    color={outcomeColor(variable.name)}
                    levelLabel={levelLabel}
                  />
                )}
              </ChartFigure>
            </>
          ) : null}
        </>
      )}
    </section>
  )
}
