# ADR-0038: Change's chart header is set as a heading

**Status:** Accepted · **Date:** 2026-12-25 · **Phase:** 7

Answers the owner's note of 25 December 2026 that the formatting of the
Change page's chart title and headings is not pleasing. Revises ADR-0029
(the header's toolbar row, the state in the subtitle) for that page.

## Context

Change usually has no display controls, so the header's toolbar row held
only its right-hand half: the key and the links floated between the
subtitle and the question. Everything under the title was the same 13px
grey. The subtitle ran to six facts, most of them said elsewhere on the
page, and the question's link often fell on a line of its own.

## Decision

`ChartFigure` takes `heading`; Change's two charts pass it.

1. **Three levels down the left**: the title; the question in the reading
   serif (16.5px; 15px on a phone) with its link; one 13px line on what
   is drawn.
2. **The right edge holds the rest**: "How to read this chart" (removed
   everywhere the same day, ADR-0039) and "Download" level with the
   title, the key level with the last line, over the chart it reads. With a choice of answer ("Showing % who
   said") the key shares that control's row.
3. **The line says only what is drawn**: "Mean change, 0–7 scale · 2023 →
   2024 · a rise is better". The lede says these are the same people, the
   Countries control which countries, the value's label the order. The
   whole state stays in the PNG's subtitle (`pictureSubtitle`), which has
   to stand alone, and in the status a screen reader hears.
4. On a phone the order is the same; the links stay in the Options sheet
   and the key with the column labels.

## Alternatives considered

- **Move the key and links up beside the old subtitle.** The six facts
  and the question would still have read as one grey block.
- **The same header on every page at once.** The others have controls at
  the left of that row, so it is balanced there, and the owner asked for
  Change; `heading` makes it a small step if wanted.

## Consequences

- Change's header differs from the other pages' (the Atlas's
  and What Matters' follow it: see Revised).
- From the rule above the header to the chart, at 1280px: 202 → 188px for
  "Days exercised last week", 183 → 188 for the Secure Flourishing Index,
  197 → 210 with a choice of answer, 217 → 257 for the longest title and
  question. On a phone most are within 3px of before or shorter; the
  longest is 23px taller.

## Revised 2026-12-25: the Atlas too

The owner asked for the same on the home page, showing a question with no
display controls ("Depression screening positive"), whose row was as
half-empty as Change's.

- **The Atlas's chart passes `heading`.** Its line is the statistic, its
  scale and the year: "Mean score, 0–10 · 2024". Show, and the choice of
  answer, keep a row under it with the key at its right end; a question
  with neither has no such row.
- **A screening flag's line says "Share of people"**; it began with the
  year and named no statistic.
- **Median's reason sits beside its options, not under them**, so it moves
  nothing when it comes. The empty line held for it while the service
  might be waking (H6) is gone; it showed as a gap to whoever came first.
- **A score's link counts its questions** ("See both questions →"). It
  said "all twelve" for every score; ten of the eleven are built from two.
  This reaches every page that shows the link.
- **The default question's wording is preloaded** with its estimates
  (1.5 kB): it now stands above the chart's line and controls, and
  arriving late moved them. Layout shift on the home page, on a slow
  connection: 0.024 → 0.018.

## Revised 2026-12-25: What Matters too

The owner asked for the same here, showing "What matters most, by
country": a grey line of five facts, the links alone on a row, then a
line on how to sort. All four of the page's headers now pass `heading`.

- **The seven importance items have no question of their own to quote**:
  the catalog holds each one's words ("Being a good person"), not the
  question over them. A sentence stands in its place, counted and worded
  from the catalog: "Seven things, each rated from 0 (not at all
  important) to 10 (extremely important)." The ends are the first item's
  value labels, fetched with the estimates so that the line never grows
  over a drawn chart; without them it gives the numbers.
- **The line under it is "Mean score · Midyear survey, Nov 2023–Dec
  2024"**, the same on the three charts of the seven. The country is in
  the title, the order in the sorted column's ▼ or on the values.
- **How to sort is said beside the colour key**, over the columns whose
  labels do it, not on a row of its own. (Removed the same day, at the
  owner's request: ADR-0026, Revised.)
- **A dot ends the first of a heading's two lines, never starts the
  second**: the space before it does not break (Change and the Atlas too).
- From the rule above the header to the chart's box, at 1280px: 156 →
  137px for the matrix, 148 → 161 for one country's list, 124 → 137 for
  its split, 256 → 305 for the longest of the other questions, now in the
  reading size.
