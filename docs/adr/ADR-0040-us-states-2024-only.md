# ADR-0040: US States shows 2024 only, its header set as a heading

**Status:** Accepted · **Date:** 2026-12-25 · **Phase:** 7

Records the owner's two requests of 25 December 2026 for the US States
page: 2024 data only, and a more user-friendly layout for the area over
its chart. Extends ADR-0037 (one year, on the Atlas) and ADR-0038 (chart
headers set as a heading) to the page; revises ADR-0029 (its Year control,
where Find a state sits) and the "Why two US figures?" fold of ADR-0030.

## Context

Between the question and the chart stood seven lines: the subtitle; Show,
View, Find a state, the key and Download in one row; the question's words;
the United States figure; and a fold, "Why two US figures?", over a page
that showed one. All but the title were the same small grey. The page
opened on 2023.

## Decision

1. **2024 alone, by the Atlas's rules** (`SHOWN_WAVE`, and
   `state/oneYear.ts` for what both pages say). No Year control and no
   year in the URL. The picker lists the 85 questions asked in 2024. An
   old `wave=Y2` is dropped in silence; another year opens 2024 and says
   so. A link to a question not asked in 2024 says that, and points to its
   answers by country on Segments. The nav's links name no year.
2. **Find a state joins the question bar**, in Year's place: what, then
   where, as Countries does on the Atlas. On a phone it stays in Options.
3. **The header is a heading** (ADR-0038): the title, the question in the
   reading serif, one line ("Mean score, 0–10 · 2024"), Download level
   with the title; then Show and View, with the key at the row's end.
4. **The United States overall has a strip of its own**, right over the
   chart it is the dashed line of: the name, the number at 19px, its 95%
   CI and people. A flat band, not a white box: there is nothing to press.
5. **The second figure is explained only where there is one.** The Atlas's
   US figure is on the national weight and differs, as shown, for 213 of
   246 figures. There a button names it, "Why the Atlas says 7.14", and
   opens the reason with that figure's CI and n. Where the two agree there
   is no button.
6. **The strip counts people in the cards' words**: a share's n is the
   people who gave the answer ("18,427 people in the sample gave this
   answer"). It had said "based on 18,427 people", as if no one else had
   been asked.
7. **A question the United States was not asked says so** (Buddhist sect,
   the one such question of 2024) where an empty chart stood.

## Alternatives considered

- **The US figure as the chart's first row.** It would line up with the
  states, but the map has no rows, and its CI and n would need a hover.
- **The US figure in the heading's one line.** With its CI and n that line
  runs past the question over it and wraps on every screen.
- **Drop the Atlas's figure.** A reader who opens both pages sees two
  numbers for one country; the page should be able to say why.

## Consequences

- State figures for the 53 questions asked only in 2023 and the 15 asked
  only midyear are no longer on the site: Segments has those questions by
  country, not by state. The API still answers for them, and their files
  stay in the static tier.
- An old link that named no year meant 2023 and now opens 2024, with no
  notice; the page's opening line and the chart's both name the year.
- States rest on fewer people than in 2023 (North Dakota: 59, from 75), so
  intervals are wider. The weights are the later state weights and
  `state_y2` (`flourish_stats.weights`), as they were for 2024.
