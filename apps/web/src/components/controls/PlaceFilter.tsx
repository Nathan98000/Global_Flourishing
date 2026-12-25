// Choosing the places a chart shows — countries, or US States' states
// (ADR-0041): a button under its label like the other controls' — it
// reads its state, "All countries ▾" or "3 countries ▾"
// (F20) — opening a panel that starts with an "All countries" choice,
// then "Choose countries" with a tick per country, so "all" is never
// shown as nothing ticked. An empty selection means all of them. The
// trigger keeps a minimum width, so a selection change never moves it
// (25 Sept fix); the panel closes on Escape from anywhere (focus back to
// the trigger), when focus leaves it and on a click outside it
// (usePopupDismiss, H12), and anchors to the
// trigger's right edge when a left-anchored panel would overflow the page
// column. In the phone's options sheet (`variant="panel"`) the same
// choices sit in the sheet itself, under the label, with no popover.

import { useCallback, useId, useRef, useState } from 'react'
import styles from './PlaceFilter.module.css'
import { placeTriggerText, type PlaceWords } from './placeWords'
import { usePopupDismiss } from './usePopupDismiss'

export function PlaceFilter<Code extends string | number>({
  words,
  places,
  selected,
  onChange,
  variant = 'popover',
}: {
  words: PlaceWords
  places: readonly { code: Code; name: string }[]
  selected: readonly Code[]
  onChange: (codes: Code[]) => void
  /** `panel`: the choices in place, under the label (the phone's sheet). */
  variant?: 'popover' | 'panel'
}) {
  const details = useRef<HTMLDetailsElement | null>(null)
  const summary = useRef<HTMLElement | null>(null)
  const panel = useRef<HTMLDivElement | null>(null)
  const name = useId()
  // Anchor the panel to the trigger's right edge when, opened at the
  // right of the controls row, a left-anchored one would stick out past
  // the page column — decided on each open.
  const [anchorRight, setAnchorRight] = useState(false)
  // "Choose countries" chosen with none ticked yet: the list shows while
  // the chart still shows every country.
  const [choosing, setChoosing] = useState(selected.length > 0)
  const set = new Set(selected)
  const toggle = (code: Code) => {
    const next = new Set(set)
    if (next.has(code)) next.delete(code)
    else next.add(code)
    onChange([...next].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)))
  }

  const [open, setOpen] = useState(false)
  const close = useCallback(() => {
    if (details.current) details.current.open = false
  }, [])
  usePopupDismiss(open, details, summary, close)

  const onToggle = () => {
    const host = details.current
    const box = panel.current
    setOpen(host?.open ?? false)
    if (!host?.open || !box) return
    setChoosing(selected.length > 0)
    const column = host.closest('main')?.getBoundingClientRect().right ?? window.innerWidth
    setAnchorRight(host.getBoundingClientRect().left + box.offsetWidth > column + 1)
  }

  const label = words.many.charAt(0).toUpperCase() + words.many.slice(1)
  const all = selected.length === 0 || selected.length === places.length
  const choices = (
    <>
      <fieldset className={styles.mode}>
        <legend className="visually-hidden">{label}</legend>
        <label className={styles.option}>
          <input
            type="radio"
            name={name}
            checked={all && !choosing}
            onChange={() => {
              setChoosing(false)
              onChange([])
            }}
          />{' '}
          All {words.many}
        </label>
        <label className={styles.option}>
          <input
            type="radio"
            name={name}
            checked={!all || choosing}
            onChange={() => setChoosing(true)}
          />{' '}
          Choose {words.many}
        </label>
      </fieldset>
      {(choosing || !all) && (
        <ul className={styles.list} aria-label={`Choose ${words.many}`}>
          {[...places]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((place) => (
              <li key={place.code}>
                <label className={styles.option}>
                  <input
                    type="checkbox"
                    checked={set.has(place.code)}
                    onChange={() => toggle(place.code)}
                  />{' '}
                  {place.name}
                </label>
              </li>
            ))}
        </ul>
      )}
    </>
  )
  if (variant === 'panel') {
    return (
      <div className={styles.field} data-variant="panel">
        <span className={styles.label} aria-hidden="true">
          {label}
        </span>
        {choices}
      </div>
    )
  }
  return (
    <div className={styles.field}>
      <span className={styles.label} aria-hidden="true">
        {label}
      </span>
      <details ref={details} className={styles.details} onToggle={onToggle}>
        <summary ref={summary} className={styles.summary}>
          <span className="visually-hidden">{label}: </span>
          <span>{placeTriggerText(words, selected.length, places.length)}</span>
          <span className={styles.chevron} aria-hidden="true">
            <svg viewBox="0 0 12 12" focusable="false">
              <path d="M2.25 4.5 6 8.25 9.75 4.5" />
            </svg>
          </span>
        </summary>
        <div ref={panel} className={styles.panel} data-anchor={anchorRight ? 'right' : undefined}>
          {choices}
        </div>
      </details>
    </div>
  )
}
