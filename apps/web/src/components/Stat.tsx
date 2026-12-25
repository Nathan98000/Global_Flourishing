// One estimate with everything it must never appear without (CLAUDE.md):
// the CI and the unweighted n, in the hover cards' words ("95% CI: [X,
// Y]"; a share's n is the people who gave its answer — ADR-0022). No
// weight code: the tooltips dropped those in the 24 Sept review, and this
// line followed.

import type { EstimateRow } from '../api/types'
import { sizeLine } from '../charts/theme'
import { ciLabel, formatCI, formatEstimate } from '../format'
import { lowerFirst } from '../labels'
import styles from './Stat.module.css'

export function Stat({ row }: { row: EstimateRow }) {
  const size = sizeLine(row)
  return (
    <span className={styles.stat}>
      <strong className={styles.estimate}>{formatEstimate(row.estimate, row.stat)}</strong>
      <span className={styles.meta}>
        {row.ci_lo !== null && row.ci_hi !== null && (
          <>
            <span className={styles.whole}>
              {ciLabel(row.ci_level)}: {formatCI(row)}
            </span>
            {size && ' · '}
          </>
        )}
        {size && <span className={styles.whole}>{lowerFirst(size)}</span>}
      </span>
    </span>
  )
}
