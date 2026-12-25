# Design review, round 4 — does it look good, and is it easy to use and understand?

Review the whole Flourish Atlas website with fresh eyes, as a demanding product designer would. Answer two questions for the owner:

1. **Does it look good?** Not "is it consistent with its own tokens", but would a designer admire it, and would a visitor trust it and want to stay?
2. **Is it easy to use and understand** for someone curious about wellbeing around the world, with no statistics training, who arrived from a link and will leave in a minute if lost?

Three rounds came before this one (21–22 October 2026). The first concentrated on the controls, the second checked its fixes, and the third went deep on keyboard, screen readers and slow networks. The look got only a short section in the first round, and nobody has judged the site as a whole since it was reorganised. That is this round's job. It is not a re-check of F1–F22, G1–G18 or H1–H18.

This session **reviews and proposes**. Change no app code and commit nothing.

## Order of work

The order matters: judge first, then read the history. You can't un-know a rationale once you have read it.

1. Get the site running.
2. First look, before you open any earlier review, prompt, ADR or source file.
3. Fresh visitors do real tasks.
4. Judge the look, then the understanding.
5. Compare with three respected sites.
6. Only now read the history, and use it to filter what you found.
7. Write the report.

## 1 · Get it running

Work in the main checkout, `/Users/nathann/Downloads/Projects/Global_Flourishing`, on `main`. The real data lives only there. `main` was at `0360335` (v0.12.1) on 24 December, which is also what the live site runs.

```sh
rsync -a --delete --exclude .DS_Store data/static/ apps/web/public/data/
make api   # :8080 — Change, Correlates and US States need it
make web   # :5173
```

- **Real data check:** the Atlas lists 23 countries, with Indonesia first. Don't run `make test` or `make web-fixtures`; they replace the data with a two-country sample.
- **Ports:** if :8080 or :5173 is already serving this checkout, use it and leave it running. Leave :4173 alone. Stop only what you started.
- **Review the local site, not the live one.** On 24 December the live data service was answering with errors, so https://flourish-atlas.pages.dev showed Change, Correlates and US States as "offline". Note whether that is still so, and judge once how the site looks to a visitor in that state. Don't try to fix it here.
- **Screenshots:** use headless Playwright (it is in `apps/web/node_modules`), at 1280 × 800 and 390 × 844 for everything, plus 768 and 1680 wide for layout. Take the phone shots at 2×. Do one pass at 390 in WebKit, the engine iPhones use.
- **Look at every screenshot you take.** A measurement supports a visual judgement; it doesn't replace one.
- Save the screenshots in `~/Downloads/flourish-atlas-review-4/`, outside the repo, so the owner can open them. Earlier rounds used a temporary folder that gets cleaned up.

## 2 · First look

Open each page cold at 1280 and at 390: Atlas, Change, What Matters (its three views), Correlates (its three views), US States (chart and map), Segments, Methods, the Codebook and one of its entries. For each, write down straight away, before analysing anything:

- where your eye goes first, second and third, and whether that is the right order;
- what you think the page is for, and what you'd do next;
- one word for how it feels;
- the thing you'd be embarrassed to show another designer, if there is one.

Then put all the pages side by side in one contact sheet per width. Do they look like one site? Which is the weakest?

Keep these notes as written. They go in the report.

## 3 · Fresh visitors

You have read this project's instructions, so you are no longer a first-time visitor. Use about four subagents that are. Give each a persona, a width, its tasks and a small script for driving the site (open, click, type, hover, screenshot), and nothing else: not your opinions, and an instruction to judge only what is on the screen and not to read the repo.

- **Personas:** a curious member of the public on a phone; a student on a laptop; a journalist on a deadline; a researcher deciding whether to trust the numbers.
- **Before the first click,** each one says what the site is, who is behind it, and what they expect behind each name in the nav (Atlas, Change, What Matters, Correlates, US States, Segments, Methods).
- **The tasks** are new, because the earlier rounds' tasks shaped the fixes. Spread them out so that at least two visitors do each one:
  1. Are people in the United States doing better or worse than people in the United Kingdom, and is the difference real?
  2. What share of people in Brazil go to religious services every week?
  3. In Germany, are women more anxious than men?
  4. Where did people's financial situation change the most between 2023 and 2024?
  5. What matters more to people in Nigeria than to people in Sweden?
  6. Which US state is the loneliest, and would you repeat that in an article?
  7. What goes along with being hopeful about the future? Does this show what makes people hopeful?
  8. Get a chart you could put in an article, with everything a reader needs to understand it on its own.
- **Each visitor reports** the path taken, every hesitation or wrong turn, every word they didn't know, their answer, how sure they are, and what they would tell a friend the chart showed.

Work out the right answers yourself from the served data, so that "right" and "wrong" are facts. The most useful result is a confident wrong answer.

These are simulated visitors, which is weaker evidence than real people. Say so in the report, and name the two or three things most worth trying on a real person.

## 4 · Judge the look

- **First impression.** In the first screen, does the data lead, or the furniture around it? Blur the screenshots heavily: what still stands out?
- **Hierarchy.** Between the nav and the first data point, count the lines of text, the text sizes and the greys. What repeats? What could go without a visitor missing it?
- **Alignment and spacing.** Check left edges, baselines, control heights and the gaps between blocks, within a page and from page to page. Is the space deliberate: generous where it separates, tight where it groups?
- **Type.** Sizes, weights, line lengths, and how the serif and the sans work together. Is anything too small, too grey or too alike?
- **Colour.** Does it do enough? Does it draw attention to what matters, or is the page a uniform beige?
- **The charts as objects.** These are the product, so spend the most time here. For each kind of chart: size and weight of the marks, the visibility of the intervals, gridlines, labels, key, density, proportions, and how it looks at rest, on hover and on a phone. Would a good newspaper print it as it is? If not, what would its graphics desk change?
- **Character.** Does the site have an identity that belongs to this subject, or could the same look sit on any report? What would someone remember tomorrow?
- **The in-between states.** The question picker, the Options sheet, menus, hover cards, loading, empty and offline states: do they get the same care as the main view?

## 5 · Judge the understanding

- **Arrival.** Does the home page tell a newcomer what this is, what "flourishing" means, why to believe it, and where to start? Is the Secure Flourishing Index the right thing to meet first?
- **The way around.** Do the page names say what is behind them? Does each page lead to a sensible next one? Where are the dead ends?
- **The point of each chart.** Can a visitor say in one sentence what a chart shows? Does the page ever help them notice something, or is all the noticing left to them?
- **Wrong conclusions.** For each page, name the most likely false thing a visitor would leave believing: a ranking made of near-ties, a cut-off axis that exaggerates, a correlation read as a cause, a negatively named question read backwards. Does anything on the page prevent it?
- **Controls.** Is it clear what can be clicked, what it will do, and what just changed? Is any control there that few visitors need?
- **Words.** Collect every word or phrase a lay reader would stumble on, where it appears, and a plainer version.
- **Methods and the Codebook.** Would a lay reader get what they came for in a minute? Would a researcher find enough to trust the numbers?
- **Sharing.** Copy a link, download a PNG, and look at the link-preview image (`apps/web/public/og.png`). Does each make sense to someone who has never seen the site?

Accessibility had its own round. Report a problem if you meet one, but don't repeat the audit.

## 6 · Compare

Capture three respected sites that explain survey or country data to the public, at the same two widths. Suggestions: Our World in Data, Pew Research Center, the World Happiness Report. Choose better ones if you know them.

For each, say what it does better than this site and what this site does better. Borrow principles, not looks.

## 7 · Then read the history

Now read `docs/PROPOSAL.md` §4.1 and §4.4, `docs/adr/ADR-0012-visual-identity.md`, the ADR titles in `docs/adr/README.md` (and any ADR one of your findings touches), `apps/web/src/styles/tokens.css`, and the summary, owner's decisions and "Keep" sections of `docs/reviews/design-3-2026-10-22.md`.

Use them to:

- drop anything already decided for a reason that still holds;
- mark anything an earlier round called fixed that still fails;
- find the cause of each remaining problem in the code, so the proposal and its effort are realistic.

**Decisions that stand:** the names Mean, Median, Distribution and 95% CI; the "SFI: …" and "Not …" question names; every number with its 95% CI and n in its card; thin estimates shown and marked, never hidden; charts ordered by value, never A–Z; no data tables; no line of text under a chart; no world map; one light theme; the Codebook reached through Methods; US States opening on the chart; every state on its own.

**Project rules that stand:** the URL holds the page's state and old links keep working; labels and statistics come from the server, not the web app; first load under 250 kB gzipped; no paid services; no drop in accessibility.

Fresh eyes may still conclude that a decision is hurting the site. Challenge **at most two**, only where you'd stake the review on it, and label each **reverses an owner decision**, with what is gained and what is lost.

### Leads from a quick look

I saw these on the live site on 24 December. Check them after your own pass. Some may be wrong, and they are not the limits of the review.

- **Atlas at 390:** the key promises a "95% CI" line, but the dot hides it for most countries.
- **Atlas at 1280:** the dots look small and faint for the space the chart has.
- **Atlas at 1280:** Question, Year and Countries differ in height and don't line up. "Show" is indented from the left edge, and it sits on a different line from the key and links beside it.
- **Segments at 1280:** the "Split by" and "then by" boxes differ in height, width and text size.
- **Every chart page:** the question's name appears in the question box and again as the chart's title just below. On the Atlas, "mean" appears in five places before the first data point.
- **Every page at 1280:** the introduction sits close under the nav, while the blocks below it have plenty of room.
- **`README.md`:** its screenshot shows a version of the site from before October.

## 8 · The report

Write `docs/reviews/design-4-<YYYY-MM-DD>.md`, dated the day you run it. The owner isn't a designer: use plain language, and explain any design term in a few words. It should take ten minutes to read, so put supporting detail in an appendix.

1. **Verdict.** Three or four sentences answering the two questions at the top, honestly. Then: "If you do only three things: …"
2. **Scores.** A table with a row per page and a column each for first impression, clear purpose, readable charts, ease of use, visual polish, and the phone. Score 1–5, where 3 is "fine, forgettable" and 5 is "I'd show this to other designers". Give a reason for every 1, 2 and 5.
3. **Findings, most important first, at most 15.** One strong finding beats five small ones; group small flaws that share a cause. For each:
   - what is wrong, in one sentence;
   - where: the page's URL, the width and the screenshot;
   - who it hurts, and how;
   - what to do, specifically enough to build;
   - whether it is about **look**, **ease of use** or **understanding**;
   - size: small, medium or large.
4. **The fresh visitors.** A table of tasks, outcomes and where each went wrong, with the wrong answers first.
5. **What to keep.** What works, and why, so a later change doesn't lose it.
6. **Questions for the owner.** Only decisions that are theirs, each with options and your recommendation.
7. **Appendix.** First-look notes, the words table, the comparison, the leads checked, what wasn't tested, and the commit reviewed.

**Show the proposals.** For the three to five changes that matter most to the look or the layout, make a page, `~/Downloads/flourish-atlas-review-4/compare.html`, with today's screenshot beside a mockup of the proposal, at 1280 and at 390 where both change. Use the site's own fonts and tokens, unless changing them is the proposal. Look at each mockup next to its original and drop it if it isn't clearly better.

Don't stop to ask questions along the way; collect them for the report. Don't write an implementation prompt: that comes after the owner has answered.

Finish with a short message: the verdict in two sentences, the three most important changes, how many questions are waiting, and where the report and `compare.html` are.
