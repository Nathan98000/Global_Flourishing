# ADR-0034: Bolder marks, one hover card, no adjustment box on US States

**Status:** Accepted · **Date:** 2026-12-24 · **Phase:** 7

Records the owner's decision of 24 December 2026 on the fourth design
review (`docs/reviews/design-4-2026-12-24.md`): findings 1–3 are fixed
now. The review's other findings are not decided here, and nothing in
them is built. Revises ADR-0013 (the adjusted state weights leave the
page), ADR-0022 (its two card renderers), ADR-0029 (the adjustment
switch in US States' toolbar) and ADR-0032 (a mouse and a tap no longer
keep Plot's own tip on a chart of rows).

Related: ADR-0010 (chart rendering, `var(--token)` colours), ADR-0011 and
ADR-0031 (thin estimates shown, hollow), ADR-0033 (rows on Change and
Segments).

## Context

- **The dots were a third smaller than specified.** Every dot was meant
  to be 9 px across (`r` 4.5). ADR-0031 made `r` a function, to draw thin
  estimates smaller, and Plot runs a function's values through its own
  size scale: every dot was drawn at `r` 3. A 2 px ring in the page's
  colour covered part of that, leaving about 4 px of colour, and hid
  most narrow intervals.
- **Cards ran off phones.** On Change at 390 px every card tapped was cut
  off, by up to 220 px, with the chart's printed values drawn over it; on
  Segments, nine in ten. Plot opens a card to the right when neither side
  has the room, and each Segments panel is its own SVG, which clips what
  runs past it. With two splits the cards were cut on a desktop too.
- **"Adjust for who answered in each state" changed no state's figure.**
  The adjusted weight is the state weight times one constant within each
  state, so every state's estimate and interval are identical with it on.
  Only the United States overall line, which pools the states, moved: by
  about 0.001 or less on the three measures compared.

## Decision

1. **Marks (`charts/theme.ts`).** `dotStyle` draws every dot: 9 px across,
   its radius given with `scale: null` so Plot draws it as given; solid
   with no ring, or hollow in its hue when thin. The interval is a 3 px
   line (`INTERVAL_WIDTH`) in one of two new tokens: `--interval`, a step
   lighter than the teal dot it runs through, and `--interval-neutral`
   under a dot in a domain hue. Both are at least 3:1 on the page and the
   surface (`tokens.test.ts`). The Distribution's whisker loses its
   surface halo, which erased the tops of a phone's narrow bars. The key,
   the PNG's key and the Methods diagrams draw the same marks. Bars keep
   their capped ink whisker.
2. **One card on a chart of rows (`charts/readableRows.ts`).** A mouse
   over a row, a tap on it and the keyboard open the same card, over the
   drawing. It sits beside its mark on the side with the room, else over
   or under the row, always inside the chart's width and slid to stay on
   the screen, with a tail pointing at the mark. A row is read across its
   whole width, label and value included. A tap on the same row closes
   the card; a click holds it, as Plot's did. This covers the Atlas,
   Change, Segments, US States' chart and What Matters' charts. The
   Distribution, the maps, the grids and Find a state's pinned card keep
   their own.
3. **US States has no adjustment box.** The box, its reason and the
   `adj` in the page's state go. An old `adj=true` link opens the same
   view without it and with no notice, since it shows the same states'
   numbers. The API keeps its `adj` parameter.

## Alternatives considered

- **A constant `r`, with thin dots as a second mark** — two marks to keep
  in step for one size difference.
- **Plot's tip with a chosen anchor on a phone** (US States' pinned
  card) — it stays inside the chart, but is still clipped by a Segments
  panel and still lies under values drawn after it.
- **The new card on phones only** — two cards to keep alike, and the
  two-split Segments cards stay cut off on a desktop.
- **The interval in the dot's own hue** — under a yellow or pink dot it
  falls below 3:1.
- **Keeping the box with a note that it changes nothing** — a control
  that does nothing is a question the page then has to answer.
- **A notice on old `adj=true` links** — it would report a loss where no
  state's number differs.

## Consequences

Easier: the estimates and their intervals are the strongest thing on the
page; every card can be read whole on a phone; a new chart of rows gets
its card for free from `withReadableRows`.

Harder: a card on these charts is HTML, so it is never in the PNG (Plot's
was only there if held open); `dotStyle` must be used for any new dot, or
Plot's size scale returns.

Where an interval is narrower than its dot, no line shows; the card still
gives it. Revisit the adjusted state weights if a release's vary within a
state.
