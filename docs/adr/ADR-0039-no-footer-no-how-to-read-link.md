# ADR-0039: No footer, and no "How to read this chart" link

**Status:** Accepted · **Date:** 2026-12-25 · **Phase:** 7

Answers the owner's request of 25 December 2026 to remove the footer and
the "How to read this chart" link from every page. Revises ADR-0029 (the
toolbar's links), ADR-0038 (what sits beside a heading) and proposal §3.7
(the citation in every page's footer).

## Context

The footer held two things: the data citation and a link to "How to read
the charts". Every chart's header, or a phone's Options sheet, held the
same link beside Download.

## Decision

1. **The shell has no footer.** A page ends where its content ends.
2. **A chart's header offers Download alone**, level with the title or at
   the right of the toolbar's row; the phone's sheet offers the CSV and
   the PNG.
3. **The section itself stays**: Methods still opens with "How to read the
   charts", first in its contents list, at the same address
   (`/methods#how-to-read-the-charts`), so old links work.
4. **The citation stays where the data are described and where a chart
   leaves the site**: at the top of Methods and in its Data section, on
   every downloaded PNG, in the README and in `CITATION.cff`. The
   proposal notes that the data-use terms ask for it, so none of these
   may be dropped with the footer.

## Alternatives considered

- **Keep a one-line citation at the foot of every page.** It is still a
  footer, and the request was to remove it.
- **Move the citation to the header or the lede.** It would take the
  space at the top of every page that the design reviews won back.

## Consequences

- The data source's DOI is one step away, on Methods, rather than on every
  page; the home page's lede still names the study.
- A reader who does not know the marks finds them through Methods, the
  chart's key and the hover cards.
- If the study's team asks for the citation on every page, it comes back.
