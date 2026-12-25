# ADR-0026: What Matters sorted from its column labels

**Status:** Accepted · **Date:** 2026-10-21 · **Phase:** 7 · Extended to every chart, the corner's name sort removed, by ADR-0029; the Within a country matrix sorts too (Revised, below)

Revises how the By country matrix is sorted (the "Sort countries by"
drop-down and the Order buttons of the What Matters PR, ADR-0018's
sort column); the URL state (`sort`, `dir`) is unchanged.

## Context

The owner asked on 21 October 2026 for What Matters to be sorted by
clicking a column label on the chart — what matters, or by country — a
second click reversing it, and for the drop-down and control buttons to
go.

## Decision

- **The labels are the control.** `HeatTable` takes an `onSort`: every
  column label, and the corner ("Country"), becomes a button. An item's
  label sorts the countries by it, high first; the corner sorts them by
  name, A to Z; the label already sorted on reverses the order. The
  sorted label wears ▼ or ▲ and `aria-sort`, as before, and a new sort
  still scrolls its column into view on a phone.
- **No other sort control.** The By country view loses its drop-down and
  Order buttons; one line under the matrix says how to sort it. The
  links stay what they were (`?sort=MONEY&dir=asc`).
- **A group, not an image.** With buttons inside, the matrix's chart node
  is a labelled group (`ChartFigure interactive`), as the Correlates
  list's is, so assistive tech reaches them.

The Within a country matrix (rows in the demographic's own order) and
the Other questions chart keep their controls.

## Alternatives considered

- **Keep the drop-down beside the headers** — the owner asked for one
  control; two that do the same thing invite doubt about which wins.

## Consequences

Easier: sorting where the eye already is. Harder: a reader who never
hovers a label may not find the sort — the line under the matrix says
it.

## Revised 2026-12-25: the split within a country sorts too

The owner asked for the Within a country matrix, split by a demographic,
to be sorted by clicking a column header.

- **An item's label sorts the groups by it**, highest first, the same one
  again lowest first; a group with no estimate for it is last either way,
  ties in the groups' own order. The CSV follows, as before.
- **The matrix still opens in the groups' own order**, and the corner
  ("Age band") goes back to it; again reverses it (old to young). ADR-0029
  took the corner's sort away because names have no order worth reading;
  ages, income fifths and levels of education do. The By country corner
  stays a plain label. The corner says the demographic alone, not "Age
  band ↓ · what matters →", whose arrows would read as a sort's.
- **Its order is its own in the URL**: `gsort` (an item's code; absent =
  the groups' order) and `gdir`, so neither matrix re-sorts the other.
  Another country keeps the order; another demographic keeps an item's
  and drops a reversal.
- **A label's button now fills its cell.** The cell kept its own padding
  under the button's, so labels had 64px of a 104px column and ran to four
  lines; with one padding the header of both matrices is two lines (By
  country: 48px tall, not 86).
- **No line says how to sort**, on either matrix: the owner asked for it
  to go. What is left to say it is the arrow on the sorted label and the
  underline on hover; both are buttons with `aria-sort`, so assistive tech
  hears it.
