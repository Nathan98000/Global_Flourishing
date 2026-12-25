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
2. **The right edge holds the rest**: "How to read this chart" and
   "Download" level with the title, the key level with the last line,
   over the chart it reads. With a choice of answer ("Showing % who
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

- Change's header differs from the other pages'. What Matters has the
  same half-empty row and is the first candidate if this is extended.
- From the rule above the header to the chart, at 1280px: 202 → 188px for
  "Days exercised last week", 183 → 188 for the Secure Flourishing Index,
  197 → 210 with a choice of answer, 217 → 257 for the longest title and
  question. On a phone most are within 3px of before or shorter; the
  longest is 23px taller.
