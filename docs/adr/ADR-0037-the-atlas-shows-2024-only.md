# ADR-0037: The Atlas shows 2024 only

**Status:** Accepted · **Date:** 2026-12-25 · **Phase:** 7

Records the owner's decision of 25 December 2026: the home page shows
only 2024 answers, and its 2023 and Midyear options go. Revises ADR-0029
(the Atlas's question bar loses its Year) and ADR-0033 (what the nav
carries to and from the Atlas).

## Context

The Atlas opened on 2023 with a switch to Midyear and 2024. Of the 153
questions it could chart, 85 were asked in 2024 (all 85 also in 2023), 53
only in 2023 — childhood, personality, religious teachings — and 15 only
in the midyear survey. A page of 2024 answers has nothing to draw for
those 68.

## Decision

1. **One year, no control.** `ATLAS_WAVE` (`state/search.ts`) is 2024.
   The question bar holds the question and the countries. The year stays
   in the subtitle, the CSV's name and, new, the page's opening line; the
   boot page preloads the 2024 file.
2. **The picker lists the 85 questions asked in 2024.** The others are
   left out rather than greyed, as they are on Change and Correlates:
   greyed, a "Midyear" topic with nothing to choose would stay on the
   page. A search that finds none says the page lists 2024's questions
   and that Segments has the other years.
3. **The other questions are charted on Segments.** The Codebook's
   "Chart it" links go there, on a year the question was asked
   (`state/chartLink.ts`). An Atlas link to one says there are no 2024
   answers and links to them on Segments, with no request made.
4. **The URL names no year.** An old `wave=Y2` is dropped in silence. An
   old `wave=Y1` or `wave=MY` opens 2024 and says the link asked for
   another year. The nav carries the question to the Atlas only when it
   was asked in 2024, and carries 2024 on from it, so Segments and US
   States open on the year just seen.

## Alternatives considered

- **Keep the switch, open on 2024.** Not what was asked: the options
  were to go.
- **Grey the 68 questions out in the picker.** Kept the retired years on
  the page as things that cannot be chosen.
- **Leave the 68 out with no pointer.** The Codebook would link to a
  page that cannot show them.

## Consequences

- 2023 figures for every country side by side on one chart are no longer
  on the site; Segments has them split by a group, and Change has the
  difference between the years.
- An old Atlas link that named no year meant 2023 and now opens 2024.
  Nothing in such a link says which was meant, so it raises no notice;
  the subtitle names the year.
- 2024 rests on fewer people than 2023 (those who answered again), so
  intervals are wider. The weights are the Wave 2 ones
  (`flourish_stats.weights`), as they were.
- The 2023 by-country files stay in the static tier: Segments orders its
  countries by them.
