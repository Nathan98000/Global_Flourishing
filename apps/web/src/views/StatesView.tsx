// US States (Phase 5): state-by-state estimates from 2024 — the one year
// the page shows (ADR-0040) — on the state-calibrated weights
// (/v1/states), as a choropleth or a ranked chart, read against the US
// overall figure on the same weights, in a strip over the chart. States
// are labelled by the server's own codes, every state its own
// (ADR-0028); the 157 US respondents without a state are simply absent.

import { Link, getRouteApi } from '@tanstack/react-router'
import { Suspense, lazy, useMemo, useRef, useState } from 'react'
import { NetworkError } from '../api/errors'
import { useEstimates } from '../api/estimates'
import { useBootStatus, useMeta } from '../api/meta'
import { useStates } from '../api/states'
import type { EstimateRow, Stat } from '../api/types'
import { useVariable, useVariables } from '../api/variables'
import { ChartFigure } from '../charts/ChartFigure'
import { ChartKey } from '../charts/ChartKey'
import { SortHead } from '../charts/SortHead'
import { holdPointerTips } from '../charts/pointerHold'
import { RankedBar, type Reference } from '../charts/RankedBar'
import { CSV_SENTENCE } from '../charts/summary'
import { outcomeColor, plotValue, sizeLine } from '../charts/theme'
import { EmptyState } from '../components/EmptyState'
import { ErrorState } from '../components/ErrorState'
import { PagePlaceholder } from '../components/PagePlaceholder'
import { LoadingBlock } from '../components/Loading'
import { InvalidParamsNotice } from '../components/Notice'
import { OfflineLine } from '../components/StillWorks'
import { Skeleton } from '../components/Skeleton'
import { Stat as StatLine } from '../components/Stat'
import { WordingPanel } from '../components/WordingPanel'
import { Disclosure } from '../components/controls/Disclosure'
import { OptionsSheet } from '../components/controls/OptionsSheet'
import { QuestionPicker } from '../components/controls/QuestionPicker'
import { RadioRow, type RadioOption } from '../components/controls/RadioRow'
import { csvLabels, downloadTextFile, responseToCsv } from '../export/csv'
import { exportFilename, type ExportName } from '../export/filename'
import { ciLabel, formatCI, formatEstimate } from '../format'
import { groupValueLabel, highestLevel, outcomeLevels, scaleSubtitle } from '../labels'
import { DEFAULT_DIR, reversed } from '../sortRows'
import { searchNavigation } from '../state/navigate'
import { NO_MATCH_NOTE, OTHER_YEAR, YEAR, askedThisYear, otherYearAsked } from '../state/oneYear'
import { SHOWN_WAVE, statesRequest, statesSearchParams, type StatesSearch } from '../state/search'
import { NARROW_VIEWPORT, useMediaQuery } from '../useMediaQuery'
import { WAVE_NAMES } from '../waves'
import { US_COUNTRY_CODE, sortStateRows } from './stateRows'
import styles from './AtlasView.module.css'
import {
  countOf,
  keyCiLevel,
  keyThinBelow,
  noAnswersLine,
  orderPhrase,
  stateLine,
  updatedLine,
} from './viewState'

const StatesMapPanel = lazy(() => import('./StatesMapPanel'))

/** The US figure's name, on the chart's line and in the strip over it (F14). */
const US_OVERALL = 'United States overall'

const route = getRouteApi('/states')

export function StatesView() {
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const meta = useMeta()
  const boot = useBootStatus()
  // Find a state: the state picked out, until cleared.
  const [found, setFound] = useState<string | undefined>()
  const narrow = useMediaQuery(NARROW_VIEWPORT)
  // Finding a state shows it (G5): once the chart has drawn its pinned
  // card (or the map its outline), that part of the chart comes to the
  // middle of the screen — smoothly, unless motion is reduced, when it is
  // there at once. On a phone the state is found in the Options sheet:
  // the page moves once the sheet has closed (H4), never under it.
  const scrollPending = useRef(false)
  const showFound = () => {
    scrollPending.current = false
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const chart = document.querySelector('main figure [data-chart]')
        // The pinned card: the tip that holds text (the hover tip is empty).
        const pinned = [...(chart?.querySelectorAll('g[aria-label="tip"]') ?? [])].find(
          (tip) => tip.textContent,
        )
        const target = pinned ?? chart
        const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        // The page moves under a resting mouse: no second card (H4).
        holdPointerTips()
        target?.scrollIntoView?.({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
      }),
    )
  }
  const find = (code: string | undefined) => {
    setFound(code)
    if (code === undefined) return
    if (narrow) scrollPending.current = true
    else showFound()
  }
  const sheetClosed = () => {
    if (scrollPending.current) showFound()
  }
  const variables = useVariables()
  const variable = variables.data?.byName[search.outcome]
  const chartable = variable !== undefined && variable.servable
  const detailQuery = useVariable(chartable ? search.outcome : null)
  const detail = detailQuery.data?.detail
  const dir = search.dir ?? DEFAULT_DIR
  const stat: Stat = search.stat ?? (variable?.default_stat as Stat | undefined) ?? 'mean'
  const isCategorical = variable?.default_stat === 'proportion'
  const levels = useMemo(() => outcomeLevels(detail), [detail])
  const activeLevel = search.level ?? levels[0]?.value
  const levelLabel = levels.find((entry) => entry.value === activeLevel)?.label

  const setSearch = (patch: Partial<StatesSearch>) => {
    void navigate(searchNavigation(statesSearchParams({ ...search, ...patch })))
  }

  // A link's question not asked in 2024 has nothing to show here: the
  // page says so — no request for a year it lacks.
  const yearAsked = chartable && askedThisYear(variable)
  const request = yearAsked ? statesRequest(search, variable) : null
  const states = useStates(request)
  const response = states.data
  // The US overall figure the states are read against: the whole US on
  // the same state weight (the server resolves it from the weight
  // table for the state scope) — so the reference and the rows share a
  // weight. The Atlas's own US figure, on the national weight, waits in
  // the note beside it.
  const overall = useEstimates(
    yearAsked
      ? {
          outcome: search.outcome,
          wave: SHOWN_WAVE,
          stat,
          by: [],
          scope: 'us_state',
        }
      : null,
  )
  const national = useEstimates(
    yearAsked ? { outcome: search.outcome, wave: SHOWN_WAVE, stat, by: ['country_code'] } : null,
  )
  const pickLevel = (rows: readonly EstimateRow[]) => {
    const level = isCategorical ? (activeLevel ?? highestLevel([...rows])) : undefined
    return rows.find((row) => level === undefined || row.level === level)
  }
  const overallRow = useMemo(
    () => pickLevel(overall.data?.response.rows ?? []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [overall.data, isCategorical, activeLevel],
  )
  const nationalRow = useMemo(
    () =>
      pickLevel(
        (national.data?.response.rows ?? []).filter(
          (row) => Number(row.group['country_code']) === US_COUNTRY_CODE,
        ),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [national.data, isCategorical, activeLevel],
  )
  const served = meta.data?.meta
  const stateName = (code: string) => (served ? groupValueLabel('state', code, served) : code)

  const displayRows = useMemo(() => {
    if (!response) return []
    let rows = response.rows
    if (stat === 'proportion') {
      const level = activeLevel ?? highestLevel(rows)
      if (level !== undefined) rows = rows.filter((row) => row.level === level)
    }
    return sortStateRows(rows, dir, stateName)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [response, stat, activeLevel, dir, served])

  if (meta.isPending || variables.isPending) {
    return (
      <section>
        <h2 className="visually-hidden">US States</h2>
        <PagePlaceholder label="Loading the US States view" />
      </section>
    )
  }
  if (meta.isError || variables.isError || !served || !variables.data) {
    return (
      <section>
        <h2>US States</h2>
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

  // The questions the page can show: those asked in 2024 — and a link's
  // own, so the button names it.
  const questions = variables.data.list.filter(
    (candidate) => askedThisYear(candidate) || candidate.name === search.outcome,
  )
  // The year a question the page can't show was asked, for Segments.
  const otherYear = variable?.waves_available[0]
  const statOptions: RadioOption<string>[] | null =
    variable && (variable.scale_type === 'scale_0_10' || variable.scale_type === 'count')
      ? [
          { value: 'default', label: 'Mean' },
          { value: 'quantile', label: 'Median' },
        ]
      : null

  const askedOtherYear = otherYearAsked(search)
  const title = variable?.display_name ?? search.outcome
  // What a download is called, in words (ADR-0016).
  const exportName: ExportName = {
    measure: title,
    view: 'By state',
    waves: YEAR,
  }
  const subtitleBase =
    stat === 'proportion'
      ? levelLabel
        ? `share answering “${levelLabel}”`
        : // A screening flag has no answers to name: its share is of people.
          detail && levels.length === 0
          ? 'share of people'
          : undefined
      : variable
        ? scaleSubtitle(variable, stat, detail)
        : undefined
  // The whole state, in the controls' words (ADR-0029): the picture's
  // subtitle, and what is announced when it changes. On the page, only
  // what is drawn (ADR-0038): the value's label says the order.
  const fullSubtitle = stateLine(subtitleBase, YEAR, search.view === 'bars' && orderPhrase(dir))
  const subtitle = stateLine(subtitleBase, YEAR)
  // One US figure (F14): the whole US on the states' own weight, the
  // line the states are read against.
  const reference: Reference | undefined =
    overallRow && overallRow.estimate !== null
      ? { value: plotValue(overallRow) as number, label: US_OVERALL }
      : undefined
  // The Atlas's US figure, on the national weight, reads a little
  // differently: the strip says why, where the two differ as shown — its
  // CI and n intact.
  const atlasFigure =
    nationalRow && nationalRow.estimate !== null
      ? formatEstimate(nationalRow.estimate, nationalRow.stat)
      : undefined
  const atlasDiffers =
    nationalRow !== undefined &&
    atlasFigure !== undefined &&
    overallRow !== undefined &&
    atlasFigure !== formatEstimate(overallRow.estimate, overallRow.stat)
  // The states this chart has, by the server's names (a list to pick
  // from, A–Z — not a sort).
  const stateOptions = [...new Set(displayRows.map((row) => String(row.group['state'] ?? '')))]
    .filter(Boolean)
    .map((code) => ({ code, name: stateName(code) }))
    .sort((a, b) => a.name.localeCompare(b.name))
  const extremes = (() => {
    const valid = displayRows.filter((row) => row.estimate !== null)
    if (valid.length === 0) return 'No estimates to show.'
    const sorted = [...valid].sort((a, b) => (b.estimate ?? 0) - (a.estimate ?? 0))
    const top = sorted[0] as EstimateRow
    const bottom = sorted[sorted.length - 1] as EstimateRow
    return `Highest: ${stateName(String(top.group['state']))} ${formatEstimate(top.estimate, top.stat)}; lowest: ${stateName(String(bottom.group['state']))} ${formatEstimate(bottom.estimate, bottom.stat)}.`
  })()

  // Find a state (F1): picked out on the map and the chart, its card
  // held open — view state, not data, so not in the URL. In the question
  // bar, where the other pages choose countries (ADR-0040); on a phone,
  // in the options sheet.
  const findState = (
    <label className={styles.field}>
      <span className={styles.fieldLabel}>Find a state</span>
      <select
        value={found ?? ''}
        disabled={stateOptions.length === 0}
        onChange={(event) => find(event.target.value || undefined)}
      >
        <option value="">Choose a state</option>
        {stateOptions.map((state) => (
          <option key={state.code} value={state.code}>
            {state.name}
          </option>
        ))}
      </select>
    </label>
  )

  // How the chart is drawn: in its header's toolbar (`inline`), or in
  // the phone's options sheet (ADR-0029).
  const chartControls = (inline: boolean) => (
    <>
      {statOptions && (
        <RadioRow
          legend="Show"
          name="stat"
          inline={inline}
          options={statOptions}
          value={search.stat ?? 'default'}
          onChange={(value) =>
            setSearch({ stat: value === 'default' ? undefined : (value as Stat) })
          }
        />
      )}
      <RadioRow
        legend="View"
        name="view"
        inline={inline}
        options={[
          { value: 'map', label: 'Map' },
          { value: 'bars', label: 'Chart' },
        ]}
        value={search.view}
        onChange={(view) => setSearch({ view })}
      />
      {isCategorical && levels.length > 0 && (
        <RadioRow
          legend="Showing % who said"
          name="level"
          inline={inline}
          wide={!inline}
          selectOnNarrow
          options={levels.map((entry) => ({ value: String(entry.value), label: entry.label }))}
          value={String(activeLevel)}
          onChange={(value) => setSearch({ level: Number(value) })}
        />
      )}
      {!inline && findState}
    </>
  )

  // The phone's line: how the chart is drawn, in the controls' words.
  const phoneSummary = stateLine(
    stat === 'proportion' ? 'Share' : stat === 'quantile' ? 'Median' : 'Mean',
    search.view === 'map' ? 'map' : 'chart',
    search.view === 'bars' && orderPhrase(dir),
  )

  return (
    <section>
      <h2 className="visually-hidden">US States</h2>
      <p className={styles.deck}>
        {/* What you can see, then what it means for reading it (F18). */}
        <span className={styles.deckLong}>
          How each US state compared with the country as a whole in {YEAR}. Smaller states rest on
          fewer people, so their intervals are wider.
        </span>
        <span className={styles.deckShort}>
          How each US state compared with the country as a whole in {YEAR}.
        </span>
      </p>
      <InvalidParamsNotice
        // With no answers this year, the page's own words say it.
        invalid={askedOtherYear && chartable && !yearAsked ? undefined : search.invalid}
        message={askedOtherYear ? OTHER_YEAR : undefined}
        onDismiss={() => {
          void navigate(
            searchNavigation(
              statesSearchParams({ ...search, invalid: undefined, invalidRaw: undefined }),
              { replace: true },
            ),
          )
        }}
      />
      {/* The question bar (ADR-0029): what, then where. */}
      <div className={styles.questionBar} data-bar="question">
        <QuestionPicker
          variant="field"
          label="Question"
          variables={questions}
          wave={SHOWN_WAVE}
          unavailable={(candidate) =>
            askedThisYear(candidate) ? undefined : `Not asked in ${YEAR}`
          }
          noMatchNote={NO_MATCH_NOTE}
          value={search.outcome}
          topic={search.topic}
          onPick={(outcome) => handlePick({ outcome })}
        />
        {!narrow && yearAsked && findState}
      </div>
      {narrow && yearAsked && (
        <OptionsSheet summary={phoneSummary} onClosed={sheetClosed}>
          {chartControls(false)}
        </OptionsSheet>
      )}

      {!chartable ? (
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
                  See its answers from {WAVE_NAMES[otherYear] ?? otherYear}, by country, on Segments
                </Link>
                , or choose another question above.
              </>
            )}
          </p>
        </EmptyState>
      ) : states.isPending ? (
        <LoadingBlock height={480} label="Loading estimates" />
      ) : states.isError ? (
        states.error instanceof NetworkError && !boot.apiReachable ? (
          // Offline: no chart, so no toolbar either (G11) — one line on
          // what still works.
          <OfflineLine except="/states" className={styles.hint} />
        ) : (
          // Another failure: no chart, no header; its controls stay
          // reachable here, a way out.
          <>
            {!narrow && <div className={styles.controls}>{chartControls(true)}</div>}
            <ErrorState apiReachable={boot.apiReachable} error={states.error} />
          </>
        )
      ) : response && response.rows.length === 0 ? (
        // Asked elsewhere that year, not here (a Buddhist sect).
        <EmptyState title={noAnswersLine(['The United States'])}>
          <p>Choose another question above.</p>
        </EmptyState>
      ) : response && variable ? (
        <>
          <p role="status" className="visually-hidden">
            {updatedLine(title, fullSubtitle, countOf(displayRows.length, 'states'))}
          </p>
          <ChartFigure
            title={title}
            subtitle={subtitle}
            pictureSubtitle={fullSubtitle}
            heading
            ariaLabel={`${title} by US state (${fullSubtitle}). ${extremes}${search.view === 'map' ? ` ${CSV_SENTENCE}` : ''}`}
            intro={detail && <WordingPanel detail={detail} lead />}
            toolbar={narrow ? undefined : chartControls(true)}
            // The figure the states are read against. Its place is held
            // while it loads, so the chart doesn't move down for it.
            benchmark={
              (overall.isPending || overallRow) && (
                <div
                  className={styles.benchmark}
                  data-benchmark=""
                  data-pending={
                    overall.isPending || national.isPending
                      ? stat === 'proportion'
                        ? 'share'
                        : 'score'
                      : undefined
                  }
                >
                  <p className={styles.benchmarkFigure}>
                    <span className={styles.benchmarkName}>{US_OVERALL}</span>{' '}
                    {overallRow && <StatLine row={overallRow} />}
                  </p>
                  {atlasDiffers && (
                    <Disclosure variant="info" label={`Why the Atlas says ${atlasFigure}`}>
                      <p className={styles.methodHint}>
                        Both come from the same survey, weighted differently. Here the answers are
                        weighted state by state, so that each state can be read against this figure.
                        The Atlas weights them for the country as a whole: {atlasFigure}
                        {nationalRow.ci_lo !== null && nationalRow.ci_hi !== null
                          ? ` (${ciLabel(nationalRow.ci_level)}: ${formatCI(nationalRow)})`
                          : ''}
                        . {sizeLine(nationalRow)}.
                      </p>
                    </Disclosure>
                  )}
                </div>
              )
            }
            sortHead={
              // The chart's order is its value label's (ADR-0029).
              search.view === 'bars' ? (
                <SortHead
                  names="State"
                  value={stat === 'proportion' ? 'Share' : stat === 'quantile' ? 'Median' : 'Mean'}
                  dir={dir}
                  onToggle={() => setSearch({ dir: reversed(dir) })}
                />
              ) : undefined
            }
            chartKey={
              search.view === 'bars' ? (
                <ChartKey
                  mark={stat === 'proportion' ? 'bar' : 'dot'}
                  label={stat === 'proportion' ? 'share' : stat === 'quantile' ? 'median' : 'mean'}
                  color={outcomeColor(variable.name)}
                  ciLevel={keyCiLevel(displayRows)}
                  thinBelow={keyThinBelow(displayRows, served?.suppression)}
                />
              ) : undefined
            }
            csv={{
              kind: 'client',
              onDownload: () =>
                downloadTextFile(
                  exportFilename(exportName, 'csv'),
                  responseToCsv({ ...response, rows: displayRows }, served && csvLabels(served)),
                ),
            }}
            exportName={exportName}
            isRefreshing={states.isPlaceholderData}
            // The chart's rows are read by keyboard (ADR-0032); the map's
            // are not.
            interactive={search.view !== 'map'}
          >
            {search.view === 'map' ? (
              <Suspense fallback={<Skeleton height={450} label="Loading the map of states" />}>
                <StatesMapPanel
                  rows={displayRows}
                  responseMeta={response.meta}
                  meta={served}
                  variable={variable}
                  answer={isCategorical ? levelLabel : undefined}
                  found={found}
                />
              </Suspense>
            ) : (
              <RankedBar
                rows={displayRows}
                meta={served}
                responseMeta={response.meta}
                variable={variable}
                color={outcomeColor(variable.name)}
                levelLabel={levelLabel}
                labelColumn="state"
                reference={reference}
                highlightOf={(row) => found !== undefined && row.group['state'] === found}
                pinnedOf={(row) => found !== undefined && row.group['state'] === found}
              />
            )}
          </ChartFigure>
        </>
      ) : null}
    </section>
  )
}
