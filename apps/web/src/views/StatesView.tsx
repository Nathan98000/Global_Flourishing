// US States (Phase 5): state-by-state estimates from 2024 — the one year
// the page shows (ADR-0040) — on the state-calibrated weights
// (/v1/states), as one ranked chart (ADR-0041) whose first row is the US
// average on the same weights, ruled down through the states under it.
// States are labelled by the server's own codes, every state its own
// (ADR-0028); the 157 US respondents without a state are simply absent.

import { Link, getRouteApi } from '@tanstack/react-router'
import { useCallback, useMemo } from 'react'
import { NetworkError } from '../api/errors'
import { useEstimates } from '../api/estimates'
import { useBootStatus, useMeta } from '../api/meta'
import { useStates } from '../api/states'
import type { EstimateRow, Stat } from '../api/types'
import { useVariable, useVariables } from '../api/variables'
import { ChartFigure } from '../charts/ChartFigure'
import { ChartKey } from '../charts/ChartKey'
import { SortHead } from '../charts/SortHead'
import { RankedBar } from '../charts/RankedBar'
import { outcomeColor, tipText } from '../charts/theme'
import { EmptyState } from '../components/EmptyState'
import { ErrorState } from '../components/ErrorState'
import { PagePlaceholder } from '../components/PagePlaceholder'
import { LoadingBlock } from '../components/Loading'
import { InvalidParamsNotice } from '../components/Notice'
import { OfflineLine } from '../components/StillWorks'
import { WordingPanel } from '../components/WordingPanel'
import { Disclosure } from '../components/controls/Disclosure'
import { OptionsSheet } from '../components/controls/OptionsSheet'
import { PlaceFilter } from '../components/controls/PlaceFilter'
import { QuestionPicker } from '../components/controls/QuestionPicker'
import { RadioRow, type RadioOption } from '../components/controls/RadioRow'
import { STATE_WORDS } from '../components/controls/placeWords'
import { csvLabels, downloadTextFile, responseToCsv } from '../export/csv'
import { exportFilename, type ExportName } from '../export/filename'
import { formatEstimate } from '../format'
import {
  groupValueLabel,
  highestLevel,
  outcomeLevels,
  scaleEndpoints,
  scaleSubtitle,
} from '../labels'
import { DEFAULT_DIR, reversed } from '../sortRows'
import { searchNavigation } from '../state/navigate'
import { NO_MATCH_NOTE, OTHER_YEAR, YEAR, askedThisYear, otherYearAsked } from '../state/oneYear'
import { SHOWN_WAVE, statesRequest, statesSearchParams, type StatesSearch } from '../state/search'
import { NARROW_VIEWPORT, useMediaQuery } from '../useMediaQuery'
import { WAVE_NAMES } from '../waves'
import { US_CODE, US_COUNTRY_CODE, sortStateRows } from './stateRows'
import styles from './AtlasView.module.css'
import {
  countOf,
  keyCiLevel,
  keyThinBelow,
  noAnswers,
  noAnswersLine,
  orderPhrase,
  stateLine,
  statesPhrase,
  updatedLine,
} from './viewState'

/** The first row's name — what the states are read against — by what the
 * chart shows: an average, a median, a share of everyone. */
const US_NAMES: Partial<Record<Stat, string>> = {
  mean: 'US average',
  quantile: 'US median',
}
const US_OVERALL = 'US overall'

const route = getRouteApi('/states')

export function StatesView() {
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const meta = useMeta()
  const boot = useBootStatus()
  const narrow = useMediaQuery(NARROW_VIEWPORT)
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
  // table for the state scope) — so its row and the states' share a
  // weight. The Atlas's own US figure is on the national weight: the page
  // says why, where the two differ.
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
    if (search.states.length) {
      rows = rows.filter((row) => search.states.includes(String(row.group['state'])))
    }
    return sortStateRows(rows, dir, stateName)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [response, stat, activeLevel, search.states, dir, served])
  const usName = US_NAMES[stat] ?? US_OVERALL
  const usRow = useMemo(
    () =>
      overallRow && overallRow.estimate !== null ? { row: overallRow, label: usName } : undefined,
    [overallRow, usName],
  )
  // The short card (ADR-0041): the value, its CI, N.
  const tipOf = useCallback(
    (row: EstimateRow, label: string) => tipText(row, label, { answer: levelLabel, brief: true }),
    [levelLabel],
  )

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
  // The states to choose from: those the question has, by the server's
  // names — and a link's own, so its choice is never out of sight.
  const statePlaces = [
    ...new Set([
      ...(response?.rows ?? []).map((row) => String(row.group['state'] ?? '')),
      ...search.states,
    ]),
  ]
    .filter(Boolean)
    .map((code) => ({ code, name: stateName(code) }))
  const statesState = statesPhrase(search.states.length, statePlaces.length)
  // The whole state, in the controls' words (ADR-0029): the picture's
  // subtitle, and what is announced when it changes.
  const fullSubtitle = stateLine(subtitleBase, YEAR, statesState, orderPhrase(dir))
  // On the page, only what nothing else on it says (ADR-0041): the year is
  // in its opening line, the statistic in Show and over the values, the
  // range in a score's own description — which leaves what the ends of a
  // question's 0–10 scale mean. The answer a share counts is in the toolbar;
  // on a phone, where that control is in the sheet, it is said here.
  const scaleWords =
    variable?.scale_type === 'scale_0_10' && !variable.is_derived
      ? scaleEndpoints(detail)
      : undefined
  const answerWords =
    stat === 'proportion' && levelLabel ? `share answering “${levelLabel}”` : undefined
  // The Atlas's US figure, on the national weight, reads a little
  // differently: the page says why, where the two differ as shown.
  const atlasFigure =
    nationalRow && nationalRow.estimate !== null
      ? formatEstimate(nationalRow.estimate, nationalRow.stat)
      : undefined
  const atlasDiffers =
    atlasFigure !== undefined &&
    usRow !== undefined &&
    atlasFigure !== formatEstimate(usRow.row.estimate, usRow.row.stat)
  const extremes = (() => {
    const valid = displayRows.filter((row) => row.estimate !== null)
    if (valid.length === 0) return 'No estimates to show.'
    const sorted = [...valid].sort((a, b) => (b.estimate ?? 0) - (a.estimate ?? 0))
    const top = sorted[0] as EstimateRow
    const bottom = sorted[sorted.length - 1] as EstimateRow
    const us = usRow
      ? ` ${usRow.label}: ${formatEstimate(usRow.row.estimate, usRow.row.stat)}.`
      : ''
    return `Highest: ${stateName(String(top.group['state']))} ${formatEstimate(top.estimate, top.stat)}; lowest: ${stateName(String(bottom.group['state']))} ${formatEstimate(bottom.estimate, bottom.stat)}.${us}`
  })()

  // Which states the chart shows, as the other pages choose countries
  // (ADR-0041): in the question bar, or in the phone's options sheet.
  const stateFilter = (variant?: 'panel') => (
    <PlaceFilter
      words={STATE_WORDS}
      variant={variant}
      places={statePlaces}
      selected={search.states}
      onChange={(states) => setSearch({ states })}
    />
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
      {!inline && stateFilter('panel')}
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
    </>
  )
  const hasControls = statOptions !== null || (isCategorical && levels.length > 0)
  const whyAtlasDiffers = atlasDiffers && (
    <Disclosure variant="info" label={`Why the Atlas says ${atlasFigure} for the US`}>
      <p className={styles.methodHint}>
        The Atlas weights answers to match the whole country; this page weights them to match each
        state.
      </p>
    </Disclosure>
  )

  // The phone's line: how the chart is drawn, in the controls' words.
  const phoneSummary = stateLine(
    stat === 'proportion' ? 'Share' : stat === 'quantile' ? 'Median' : 'Mean',
    statesState,
    orderPhrase(dir),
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
        {!narrow && yearAsked && stateFilter()}
      </div>
      {narrow && yearAsked && (
        <OptionsSheet summary={phoneSummary}>{chartControls(false)}</OptionsSheet>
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
      ) : overall.isPending || national.isPending ? (
        // The chart waits for its first row, so the states never move
        // down for it; the note's figure comes with it.
        <LoadingBlock height={480} label="Loading estimates" />
      ) : response && variable && noAnswers(search.states, displayRows) ? (
        <EmptyState title={noAnswersLine(search.states.map(stateName))}>
          <p>Choose other states with States{narrow ? ' in Options' : ''}.</p>
        </EmptyState>
      ) : response && variable ? (
        <>
          <p role="status" className="visually-hidden">
            {updatedLine(title, fullSubtitle, countOf(displayRows.length, 'states'))}
          </p>
          <ChartFigure
            title={title}
            subtitle={scaleWords}
            narrowSubtitle={answerWords}
            pictureSubtitle={fullSubtitle}
            heading
            ariaLabel={`${title} by US state (${fullSubtitle}). ${extremes}`}
            intro={detail && <WordingPanel detail={detail} lead />}
            toolbar={
              (!narrow && hasControls) || whyAtlasDiffers ? (
                <>
                  {!narrow && chartControls(true)}
                  {whyAtlasDiffers}
                </>
              ) : undefined
            }
            sortHead={
              // The chart's order is its value label's (ADR-0029).
              <SortHead
                names="State"
                value={stat === 'proportion' ? 'Share' : stat === 'quantile' ? 'Median' : 'Mean'}
                dir={dir}
                onToggle={() => setSearch({ dir: reversed(dir) })}
              />
            }
            chartKey={
              <ChartKey
                mark={stat === 'proportion' ? 'bar' : 'dot'}
                label={stat === 'proportion' ? 'share' : stat === 'quantile' ? 'median' : 'mean'}
                color={outcomeColor(variable.name)}
                ciLevel={keyCiLevel(displayRows)}
                thinBelow={keyThinBelow(displayRows, served?.suppression)}
              />
            }
            // The chart's own rows, the US's first as it is drawn.
            csv={{
              kind: 'client',
              onDownload: () => {
                const labels = csvLabels(served)
                labels['state']?.set(US_CODE, usName)
                const us = usRow ? [{ ...usRow.row, group: { state: US_CODE } }] : []
                downloadTextFile(
                  exportFilename(exportName, 'csv'),
                  responseToCsv({ ...response, rows: [...us, ...displayRows] }, labels),
                )
              },
            }}
            exportName={exportName}
            isRefreshing={states.isPlaceholderData}
            // The chart's rows are read by keyboard (ADR-0032).
            interactive
          >
            <RankedBar
              rows={displayRows}
              meta={served}
              responseMeta={response.meta}
              variable={variable}
              color={outcomeColor(variable.name)}
              levelLabel={levelLabel}
              labelColumn="state"
              overall={usRow}
              tipOf={tipOf}
            />
          </ChartFigure>
        </>
      ) : null}
    </section>
  )
}
