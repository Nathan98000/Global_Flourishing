// The question is on the page, not behind a button (owner decision 3):
// under the chart title, a single item shows its verbatim question and
// a derived score shows the server's one-line description of what it is
// built from — with the full codebook entry one link away. Wording and
// labels come from the server; this renders, never writes copy.

import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { VariableDetail } from '../api/types'
import { countWord } from '../format'
import styles from './WordingPanel.module.css'

/** A score's link says how many questions it is built from: twelve for
 * the index, two for each of its domains and the screening scores. */
function questionsLink(count: number): string {
  if (count === 0) return 'See how it is built →'
  if (count === 1) return 'See the question →'
  return count === 2 ? 'See both questions →' : `See all ${countWord(count)} questions →`
}

/** A chart's heading where no one question stands for it (What Matters'
 * seven): a sentence in the question's place and face (ADR-0038). */
export function LeadLine({ children }: { children: ReactNode }) {
  return (
    <div className={`${styles.panel} ${styles.lead}`}>
      <p className={styles.note}>{children}</p>
    </div>
  )
}

export function WordingPanel({
  detail,
  lead = false,
}: {
  detail: VariableDetail
  /** In a chart's heading (ADR-0038): the reading serif, under the title. */
  lead?: boolean
}) {
  const codebookLink = (
    <Link to="/codebook/$name" params={{ name: detail.name }} className={styles.link}>
      {detail.is_derived
        ? questionsLink(detail.components.length)
        : 'The exact question and answers →'}
    </Link>
  )
  // No mini-label above the sentence (§9): the wording stands alone.
  return (
    <div className={`${styles.panel}${lead ? ` ${styles.lead}` : ''}`}>
      {detail.wording ? (
        <p className={styles.wording}>
          {detail.wording} {codebookLink}
        </p>
      ) : (
        <p className={styles.note}>
          {detail.is_derived
            ? (detail.label ?? 'A score computed from several questions.')
            : 'No wording is recorded for this item.'}{' '}
          {codebookLink}
        </p>
      )}
    </div>
  )
}
