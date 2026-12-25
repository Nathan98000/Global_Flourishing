# ADR-0041: US States is one chart, under the US average

**Status:** Accepted · **Date:** 2026-12-25 · **Phase:** 7

Records the owner's seven requests of 25 December 2026 for the US States
page: no map, the overall average on the chart, a shorter hover card, a
shorter note, nothing said twice, and states chosen as countries are on
the home page. Revises ADR-0030 (the map as a second view), ADR-0032 (Find
a state's held card) and ADR-0040 (Find a state in the question bar, the
United States strip, the line under the question).

## Context

The page drew the same 50 numbers twice, as a chart and as a map, and only
the chart showed how sure each was. The figure the states are read against
stood in a strip over the chart, away from the line it labelled. The range
0–10 was printed under the title, again under the question, and again in
every hover card. Find a state pointed at one row; it could not show a few
states alone.

## Decision

1. **One chart, no map.** The View control goes, with the map, its legend,
   its colours, `us-atlas` and `topojson-client`. An old `view=map` link
   opens the chart with no notice: the same states, the same numbers.
2. **The US average is the chart's first row**, whatever the order: on a
   band, in bold, its mark in ink, with its own interval and hover card.
   Its value is ruled down, dashed, through every state. It is named for
   what is drawn: "US average", "US median", or "US overall" for a share.
   It is the state-weighted figure, as the strip's was. `RankedBar` takes
   it as `overall`.
3. **The hover card is short, on this page:** the value, its 95% CI, and
   "N = 1,861" — no scale. A share's card still says what its N counts,
   "N = 18,427 who gave this answer", because the number asked is larger.
   Other pages keep their cards.
4. **The note is one sentence:** "The Atlas weights answers to match the
   whole country; this page weights them to match each state." Its button
   already gives the Atlas's figure. It appears only where the two figures
   differ as shown, beside Show.
5. **Each thing is said once.** The year is in the page's opening line; the
   statistic is in Show and over the values; a score's range is in its own
   description. What is left for the line under the question is what the
   ends of a 0–10 scale mean ("0 = Extremely unhappy, 10 = Extremely
   happy"). On a phone, a share's answer is named there, because its
   control is inside Options. The PNG and the screen reader's announcement
   keep the whole state, since they are read away from the page.
6. **States are chosen as countries are**: "All states", or "Choose states"
   with a tick for each. One control, `PlaceFilter`, serves both. The
   choice is in the URL (`states=NY,TX`); the US average stays on the
   chart whatever is chosen. The CSV holds the chart's rows, the US first.

## Alternatives considered

- **Only a labelled line for the average**, as before. Its label sat over
  the axis, far from the states at the foot of the chart, and its interval
  and N had to be printed elsewhere.
- **The US average ranked among the states.** It shows where it falls, but
  the reader has to look for it, and it moves with every question.
- **Keep Find a state beside the states picker.** Two controls for states,
  one of which the other can do.

## Consequences

- No page draws a map. What Matters' grid keeps the tints the map shared.
- A chart of a few states is on a narrower axis than one of all 50: the
  window fits what is drawn, as it does for countries.
- `RankedBar` keeps `reference`, a labelled line without a row, for
  Correlates' "All countries" average.
