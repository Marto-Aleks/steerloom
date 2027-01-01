# Using Steerloom

How dashboards, reviews, aging work and Steerloom AI behave, and
exactly how each metric is calculated. For connecting boards see
[providers](providers.md); for accounts see [authentication](authentication.md).

## Workspace and navigation

Once a briefing is open, the top navigation switches between **Workspace** and
**Dashboard**. In Supabase workspaces, **All workspaces** uses the same compact
navigation styling, spacing, hover and keyboard-focus treatment as the
workspace tabs.

A brand-new workspace opens on **Connect your board**: the sources, and under
them **Add your own AI**, which can be set up before a board is connected, or
later. Beside them a made-up sample team shows what a board tells you. A
source's form, the list of its boards and the form for an AI key open where the
sample is; in a narrow window they have the page to themselves until
**Cancel**. **Explore the demo** opens made-up teams instead. On the hosted
site, signing in with a single workspace (or creating one) opens it directly.

Once there are dashboards, the workspace shows one card per dashboard, then
the connections. **Connect another board** adds one from any provider. Compact
connection rows keep board selection and disconnect actions together, with
wrapping controls on small screens.

### Which team needs you first

On your own computer, opening Steerloom reads your saved boards, one after the
other, and puts the team that needs you most first: "Checkout needs you first".
Each card says how many things to raise and the first of them, what changed
since the last working day, and the date by which as many items as are active
now are 85% likely to be finished. On a board with a running sprint the card
speaks about the sprint. The cards fill one by one, and any briefing can be
opened meanwhile. When a board cannot be read again, its card keeps the figures
it had and says so. A card does not wait long for GitHub: while pull requests
are still being read, or when they could not be read, the line above the cards
says so, as something that waits there would be missing. With two teams or
more, **Weekly status, all teams** beside the headline copies
[one message about all of them](#weekly-status).

Until the page is loaded again, a board is read again only when you ask for it
(**Read again**, **Try again**, opening its briefing or saving its settings),
connect, change or disconnect GitHub, or come back to **Workspace** on a later
day. A page left open since an earlier day names the day its all-clear was
for. Beyond twelve boards of your own, a
card says **Read it now** and waits for you. With one board of your own
(made-up teams do not count), Steerloom opens its briefing instead. On the
hosted site the cards show no figures and read nothing; signing in opens the
briefing you read last, which reads that board.

What a card's status means:

| Status        | A team without a running sprint                                                                                                                                                                                                                                                                                                                                                                                                                  | With a running sprint                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| **At risk**   | At least two items past the usual limit, a third or more of the active work, and one and a half times this team's own usual share. It needs ten finished items to know what is usual. A week or more without any move on the board, such as a holiday, is not counted while it lasts and for two weeks after, unless such quiet weeks are usual for the team.                                                                                    | The Sprint tab says the sprint is at risk.                       |
| **Watch**     | There is something to raise; or the 85% date is further away than in each of the last four weeks, by four days and by a fifth; or, by [a clear change](#a-clear-change-or-not) against the period before, fewer items finish or a typical item takes longer. Longer times do not count while the team clearly finishes more. Neither counts while a break without any move on the board, such as a holiday, fills a fifth or more of the period. | There is something to raise, or the sprint is past its end date. |
| **Too early** | Fewer than ten items finished in the period measured, and nothing to raise.                                                                                                                                                                                                                                                                                                                                                                      | No forecast yet, and nothing to raise.                           |
| **On track**  | None of these.                                                                                                                                                                                                                                                                                                                                                                                                                                   | None of these.                                                   |

It is a judgement by fixed rules on what the board shows. A team in trouble that
does not show it on the board can still read **On track**, and a healthy team can
read **At risk** after an unusual week, or **Watch** for a few weeks after a
holiday in which part of the team worked. Where nothing on the board has moved for
five weekdays, the card of a team without a running sprint says since when: you
know whether it was a holiday.

Disconnecting a source removes its saved credentials and associated dashboards.
Removing a dashboard deletes only its configuration and team notes. Both ask
first, and neither alters boards.

In the installed app, an **Update available** button appears in the top bar
when the latest GitHub release of Steerloom is newer (its `latest.json`, from
`RELEASE` in `server/http/release.ts`). It opens what is new and the update
command to paste into Terminal or PowerShell, typed the way this copy was
installed (`server/local/command-form.ts`). On Windows, for example:
`steerloom.cmd stop; npm.cmd install -g --ignore-scripts steerloom@latest; steerloom.cmd`
(nothing runs while it installs). Nothing updates by itself: Steerloom reads
the release's version and notes, downloads no program files and replaces none,
and the sheet has no button that installs. Copies set up before the npm
package are shown the command that moves them to it
(`server/local/update-check.ts`).
**Later** hides the button for three days. The app checks on start, hourly, on each page
load (at most once a minute) and when the computer comes back online, sending
nothing but the request itself; offline or blocked, nothing is shown.
`STEERLOOM_UPDATE_CHECK=off` in `.env.local` turns the check off, so Steerloom
makes no request of its own beyond the boards and the AI it is connected to. Raise
`RELEASE.version` (YYYY.MM.DD[.n]) with each release worth installing.

Each page load starts in light mode, regardless of the operating-system theme or
a previously saved preference. Users can switch to dark mode for the current
visit.

## Dashboards and flow analysis

1. Connect Jira, Trello or Azure DevOps (Preview) and select up to ten
   boards at a time, or explore the demo: three made-up teams on your own
   computer, one on the hosted site.
2. Configure the measured workflow stages, item types, and analysis period.
   Exiting the selected stages is the completion rule.
3. Resolve structural data-quality findings and save the dashboard.
4. Review Today, your selected cards/charts, and the evidence behind each
   metric. The dashboard omits a separate Flow summary to avoid repeating these
   insights.
5. Under the headline, one line says what the briefing measures: the stages,
   the period and the item types. Owners and admins can **Change** it there,
   in a sheet over the briefing; the numbers update when the new scope is
   saved. Target time and presets stay on the full setup screen (⋯ → Adjust
   report).
6. Return to **Workspace** to open another dashboard. On your own computer
   Steerloom opens there; with one board of your own, and on the hosted site, it
   opens the briefing (the one read last). A reload stays on the briefing you had
   open. A board the server loaded in the last ten minutes is reused; **Refresh
   board** and **Read again** always ask the provider. Settings are preserved
   either way.

While a board loads, Steerloom shows what it is doing: **Reading board
settings**, **Finding items on the board** (with the number found), **Reading
status history** (for example "120 of 340 items", with a progress bar) and
**Preparing your briefing**. Large Jira boards say when only items active in
the last 12 months are loaded. When several boards load together, the status
names the board, e.g. "Board 2 of 3 · Platform". Progress shows only counts and
stage names, never item titles or credentials. If a proxy holds the stream back,
the status stays on the first step until the board arrives.

Each board is measured separately. Metrics are deterministic. The agent retains
the bounded report evidence even when some metric cards are hidden. A board with
no completed sample can show current WIP, while cycle-time/P85 estimates remain
unavailable. Missing baselines never produce an all-clear signal.

The report header keeps to the headline, one summary sentence and two review
actions. Small-sample and data-quality notices appear under the actions when
they apply. The **⋯** menu beside the headline holds **Refresh board**,
**Adjust report** (owners and admins) and **How this was measured**, which
shows the measured stages, period, refresh time and source, explains the
completion rule, and exposes the data-quality checks and cohort exclusions.
Made-up boards have names ending in "· Demo" and a **Demo data** tag, on their
card and in the top bar. They come after your own boards and never make the
headline while you have one.

The briefing reads top to bottom with each fact shown once: the headline; the
items past the usual limit, where "newly late" marks those that passed it
since the last working day, with **Where work sits now** beside them; **Needs a
decision today**, one row per signal; **When will it be done?**, the
[forecast](#forecast) for any number of items or any day, which says what the
85% date was on that day if it moved, and
[why it moved](#why-the-date-moved); and **How the team is trending**, three numbers
(throughput, cycle time, usual limit) with
[a change against the previous period](#a-clear-change-or-not) where there is a
clear one, and a small trend line, above two charts side by side: items finished
each week, and how long each finished item took. Method notes sit behind
**How it's calculated** links instead of under every card. Each one explains
the number in plain words: what it means, how it was read off this report's
items (for example, which two items sit in the middle for the median), what
counted, the finished items with the ones that set the number marked, and
what was left out and why. A "stay" in that list is one trip through the
measured columns; two stays mean the item came back. The forecast's note
says the same way what was replayed and what the dates mean.

The existing CSV parsing and mapping libraries remain available in the source,
but CSV import is not exposed in this workspace UI yet.

## Briefing headline

Each report opens with a plain-language briefing generated by fixed rules from
the report's own numbers; it never invents figures or scores people. The tone
below is not shown as a label; it decides which headline is used:

- **Insufficient**: no finished items or no median/P85 yet. The headline says
  there is not enough finished work and explicitly is not an all-clear.
- **Needs attention**: at least one active item is past the usual limit (P85),
  or a critical signal fired.
- **Watch**: a warning signal (for example work piling up in one stage or a
  throughput drop), the 85% date further away than in each of the last four
  weeks (by four days and by a fifth), fewer items finishing or a typical item
  taking longer than in the previous period by
  [a clear change](#a-clear-change-or-not), or fewer than ten finished items.
- **Steady**: none of the above.

The summary is one sentence: the usual limit (P85) and the number of finished
items it is based on, plus how typical time changed against the previous period
when that is [a clear change](#a-clear-change-or-not), or that only the slowest
items take longer, as they do when old ones get closed. Other signals get one
row each under **Needs a decision today**; its count includes the hero card
above it. "Where work sits now" shows active
items per measured stage and the share of finished items' time each stage
took. A stage is a pile-up when finished work spent 60% or more of its measured
time there, at least four active items sit there now, and they are clearly more
of the active work than that share of time explains (15 points more); where work
sits today alone never triggers it, since a snapshot of counts is noise.

Two signals read who holds the active work (the Jira assignee, the first
member on a Trello card, Azure DevOps Assigned To). **Work piles on one
person** fires when several people hold work and one of them holds at least
40% of the active items and at least five; it names the load, never a
performance. **Active items have no owner** fires when at least three active
items are assigned to nobody, and only on boards where someone holds work, so a
team that does not use the field is never flagged. Names are read with the board for the report and never saved.

## A clear change, or not

Work never finishes evenly: with nothing changed, one month can easily bring a
third more items than the month before. So Steerloom shows an arrow only when a
figure moved by more than this team's usual ups and downs. The cards say one of
four things:

| On the card                 | What it means                                                                                                                             |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **+1.8/week vs previous …** | More than this team's usual ups and downs explain.                                                                                        |
| **No clear change**         | Within them, however large the difference looks.                                                                                          |
| **Too few items**           | Fewer than five items finished in one of the two periods, or so few a week that chance alone could explain any difference in their times. |
| **Too early to compare**    | Finished work covers fewer than ten weeks, or does not go back to the start of the earlier period.                                        |

**How it's calculated** gives both values and the range that is usual for the
team.

What is usual comes from the team's own last half year. Steerloom deals its
weeks out at random into two periods of the same length, a thousand times, and
calls a change clear when at most 3 in 100 of them differ as much. A team with
uneven weeks needs a larger change than a steady one. The rule is not perfect:
on a team that did not change, about one comparison in ten still shows an arrow
on one of the three figures, and a real improvement of a small team can stay
"no clear change" for a while. A longer period sees more.

The headline, **Copy briefing**, `steerloom brief` and Steerloom AI go by the
same rule. It says that something changed, never why.

## Item keys

In the weekly chart, clicking a bar, or anywhere in its
column, freezes its tooltip in place. The item count in it is a link that opens those items in the tracker
(a Jira search `key in (…)`, or an Azure DevOps query; at most 200 keys); where
no such search exists (Trello), the first keys are listed as links. Click the
bar again, the ×, Escape, or the chart background to unpin. Hover is
unchanged.

Every item key in the briefing (oldest active work, the hero signal, finished
outliers, the evidence tables and AI answers) is a link to the item in its
source, opening in a new tab. Hovering or focusing a key shows the item's
title (Jira summary, Trello card name, Azure DevOps title), which is also
searchable in the active-work review. Titles are loaded with the board and
shown in the browser. The report the AI receives carries no item titles: it
has the figures, the project key and item keys, the names of the board, its
stages and item types, its sprints with their goals, your team notes and, when
one person holds at least 40% of the active items, that person's name. When it
reads items from the board it sees their titles too (see
[Steerloom AI](#steerloom-ai)). Keys the AI
mentions that are not on the board get a link built from the board's own
link shape (Jira `…/browse/KEY`, Azure `…/_workitems/edit/ID`); Trello card
links cannot be built from a key. The demo board carries fictional titles.

## One briefing, all its numbers

Every briefing shows the same things, whatever the board: Throughput (the
number and the weekly chart), Cycle time and the usual limit (P85), the chart
of each finished item, the items past the usual limit with the active-work
review, and on each number whether it clearly changed against the previous
period. New
dashboards read the last 90 days.

Earlier versions offered a Daily or Weekly review and a choice of metrics,
which hid some of these. That choice is gone; dashboards saved with it keep
their board, stages and period, and now show everything.

Two questions for Steerloom AI sit in the briefing header under **Ask
Steerloom AI**: **What to raise today** (talking points on the oldest active
work, for any check-in) and **Summarise this period** (a flow summary for the
selected reporting period). Each opens the chat with the question ready to
send; nothing is sent automatically. Across the briefing, a blue link ending in an arrow (→) always asks
Steerloom AI; links without the arrow open something in Steerloom itself.

## Copy briefing

**Copy briefing** in the briefing header puts a short message on the
clipboard, ready to paste into any chat or email: the board and the day
it was read, then up to three signals in the order of **Needs a decision
today**, each as the claim, the facts behind it and one thing to agree. It is
shorter than the cards: a signal lists at most three item keys and counts the
rest, and sentences that only explain a rule are left out.

Under the signals come up to three lines on the team as a whole:
**Forecast** (the date by which as many items as are active now are 85% likely
to be finished), **Flow** (throughput and typical time, each with its change
against the previous period when that is a clear one, or that there is no clear
change) and **Since Friday**, or **Since yesterday** (what finished, what is
newly late, and the 85% date when it moved, with the reason). A line with nothing
to say is left out. When nothing needs
raising, the message says so with the briefing's headline. The last line says
"From Steerloom".

Item keys stay links to the tracker. Where rich text is not accepted, the same
text is pasted plain, with up to three links under each signal.

It is built in the browser from what is on screen. It needs no AI key, asks no
server, and nothing is saved: the clipboard is the only place it goes. Nobody
is named (**Work piles on one person** says "one person"), item titles are
left out, and its only links are to items in the tracker.

On a Scrum board the **Sprint** tab has the same button on the sprint's card,
beside its questions. Its message is about the sprint on screen: the board
and the sprint, then up to three points. A sprint at risk comes first, in the
card's own words, with the three items that most need a decision; a sprint
past its end date asks to complete it in Jira. The tab's signals follow
(blocked items, a changed scope, work carried over). Under them come
**Pace** and **Since yesterday**, when the card shows them, and **Forecast**
when the sprint is on track. Between sprints the message says how the last
one ended: what finished, what was carried over or left out, and what was
added. The sprint goal is left out, like item titles.

### Weekly status

**Weekly status**, on a team's card and beside **Copy briefing** on both tabs of
a briefing, puts a message for stakeholders on the clipboard, up to four lines long:

- **Finished:** how many items in the last seven days, the latest three by
  title, and how that compares with a usual week. With a sprint in the message,
  finished means what it means in the sprint: in the board's last column.
  Without one it means past the stages you measure, and work that was done
  without passing them is named apart. Either way it counts the item types you
  measure.
- **In progress:** how many now, and how many are past the usual limit.
- **Forecast:** the 85% date and, when it clearly moved, what it was a week ago
  and what moved it: for how many items it was, or fewer items finished lately.
  With a running sprint, how many of all its items are likely to be done, and
  how many were added or taken out since then. An item closed as Won't Do counts
  as taken out.
- **Needed from you:** one ask, the most important one, or "Nothing this week."

Fixed rules write it, so it needs no AI key. It asks no server and nothing is
saved. It names no people. Trello and Azure DevOps do not tell Steerloom which
items wait for another one, so there the ask is never about that. Read it before
you send it: the names of the team and its sprint are in it, and up to four item
titles, in quotation marks and with "…" in place of a web or mail address.

**All teams in one message.** With two teams or more, **Weekly status, all
teams** beside the headline of the opening screen copies one message for the
people who follow all of them. It has a line for each team at risk or to watch,
the one that needs you most first: why, and when its work could be done. The
teams on track are named together, and so are those without figures, so silence
is never taken for good news. At the end stands one request: it names up to
three items outside the teams' boards that hold up their work, each with the
team that waits, and counts the rest. It has no item titles and no people's
names, needs no AI key and reads nothing: it is made from the cards.

### In Terminal or PowerShell

With Steerloom [on your own computer](../LOCAL-SETUP.md) and running, a
command prints the same message:

```sh
steerloom boards
steerloom brief "Checkout"
steerloom brief "Checkout" --sprint
steerloom brief "Checkout" --week
steerloom brief "Checkout" --items 40 --by 2027-03-31
```

`steerloom` stands for the command as it is typed on your computer: usually
`~/.local/bin/steerloom` on a Mac or Linux, `steerloom.cmd` on Windows.

The first lists your saved dashboards; where it shows an id beside a name, type
the id. The second prints one briefing; part of the name is enough, and with one
dashboard you can leave the name out. The third prints the message of the running
sprint, or one for each when several run. The fourth prints the weekly status,
without item titles; `--week` and `--sprint` do not go together. **Get the
Terminal command** (PowerShell on Windows) in a briefing's ⋯ menu has the command
for that dashboard, ready to copy.

The last one prints what **Copy forecast** copies from the card
[When will it be done?](#forecast): when 40 items are likely to be done, and how
many are done by 31 March. Give a whole number from 1 to 2,000, a day up to a
year ahead, or both. For the one you leave out it takes what the card opens
with: as many items as are in progress, or the end of the quarter.

The running Steerloom reads the board as it does for the page, with the
connection and the view settings you saved, and calculates the briefing on
your computer. The answer alone goes to standard output, and everything about
it (what is being read, a hint, an error) to standard error, so it can be piped
or copied. For use in a script, the command ends with 0 when it printed, 1 when
the options do not make sense or the running Steerloom did not accept the
command, is from before the option you used or did not show that it is yours, 2
when none is running, 3 when no dashboard, sprint or forecast fits, and 4 when
the board could not be read.

## Pull requests (GitHub)

Boards often have one Review stage while the waiting inside it is invisible.
On the local app, an owner or admin connects GitHub once under **Workspace
settings → GitHub** (see [providers](providers.md#github-pull-requests)): the
address, a token and the repositories (up to 10), checked together. Every
dashboard reads those repositories; a pull request counts for an item when its
title or branch names the item's key, such as `FLOW-131: fix login` or
`feature/flow-131-login`, so it shows only on that item's board. The card
lists each repository with how many pull requests it had in the last year and
how many name an item key, so a naming habit that links nothing shows at
once. Nothing new appears for items without a pull request.

- **One code trail per item.** Branch, commits, pull request, review and
  merge are read together as one code state: **no code yet** (no branch or
  pull request names the item), **coding** (a branch or a draft pull
  request), **in review** (a pull request ready for review; **no first look**
  while nobody but its author has reviewed it), **approved** (not merged) or
  **merged**. **Quiet Nd** is added when nothing has happened on the code
  (commit, push, review or comment) for a week or more.
- **Status lines.** An active item's line gets a short note only when the
  code adds something the board cannot show: no first look · 6d, coding,
  quiet 90d, in review, quiet 16d · changes asked, approved 2d, not merged,
  merged 3d ago (while the card is still at or before review), still coding
  or no code yet (while the card is in review or later). The full sentence
  shows on hover. Work that is moving and agrees with the board says nothing.
- **Code.** A box under **Where work sits now** groups every active item by
  its code state, one chip per item, coloured moving (blue), quiet for a week
  or more (amber) or waiting for a first look (orange); items with no code
  stay grey. A ring marks items where the board and the code disagree, and
  the headline counts them ("Board and code disagree on 2 items"). Choosing a
  group lists its items with a link to each and one sentence, and offers to
  ask Steerloom AI about them. One line adds how long review itself takes: a
  typical finished item's time from ready for review to merged.
  Board and code are compared against the first measured stage named like
  Review: before it is early, after it is late.
- **Pull requests wait N days for a first review** fires when the first look
  takes at least a day and at least 40% of that time.
- **N items are merged but not Done** fires when two or more active items have
  only merged pull requests, merged a day or more ago.

**Steerloom AI** gets the same code trail next to the board: each item's code state, its branch's last commit, how long its code has been quiet, whether the board disagrees, and its pull requests: for late
items, the rest of the active work and the slowest finished items (up to 30),
each with its stage and days there, and per pull request when it was ready,
first reviewed, how often changes were requested, approved, merged and last
touched. It joins the two instead of repeating the state: where an item's time
went (before any code, waiting for a first look, rework, waiting to merge, or
after the merge), where the board and the code disagree, whether work is alive
or stalled, and what several late items have in common.

For any item the summary does not cover, Steerloom AI can read its full code
trail with **get_code**, shown in the panel like its Jira reads ("Read the code
trail of MMA-1814"). It makes no new GitHub request: it looks the item up in
what the briefing already loaded, up to 200 items, and that list is never
written into the prompt; only the items it asks for are read, at most 30 per
answer. Like a what-if, it reads nothing from the board, so it works with board
reading turned off too: what it returns is the same timing, counts and sizes
the summary holds for other items, with no people and no comment text.

Only timing is used. Steerloom compares authors and reviewers on the server, so
an author's own reply is not counted as a review, but never keeps or shows
who wrote or reviewed anything, and has no per-person numbers. Pull requests
are read with the board and kept in memory only. If GitHub cannot be read, the
briefing shows why and works as before.

## Designs (Figma)

Not offered yet. The briefing shows nothing from Figma, so the app does not ask
for a Figma token or for design files (`FIGMA_IN_BRIEFING` in
`src/lib/workspace/model.ts`). A token saved with an earlier version shows as
**Workspace settings → Figma → Token saved**, with **Remove token** as its only
action. See [providers](providers.md#figma-design-files) for what the
connection reads once it is offered.

## Today signals

**Today** signals are rule-based and never score people. They are shown most
important first, board and code signals in one list: by severity first (late
work is critical), then, among signals of the same severity, blocked work and a
board with no finished history, then signals about items in progress now, then
patterns in finished work (more started than finished, fewer finished,
review wait, large pull requests). A signal that names more items comes before
one of the same kind that names fewer. The first three show; the rest sit under
"lower-priority signals". Steerloom AI gets them in the same order.

**N active items are blocked** (Jira) fires when an item in progress is flagged
as an impediment, or is linked as "is blocked by" or "depends on" an item that
is still open. It names up to three of them with what each waits on. Jira keeps
no history Steerloom reads for flags or links, so this is about now only.

Each signal card offers
a single, signal-specific Steerloom AI investigation action. Selecting it opens
chat and starts a read-only investigation using the active report context and
signal evidence. Existing provider evidence confirmations still apply. If AI is
unavailable or the request fails, chat shows the rule-based guidance; failed
prompts remain available to retry.

## Sprint tab (Jira Scrum boards)

A Jira Scrum board opens on a tab named after its running sprint; the flow
briefing is the tab beside it. A board that runs several sprints at once gets a
tab for each. The time the board was read is shown beside the tabs, and the ⋯
menu opens the sprint in Jira. The tab reads top to bottom: this sprint, the
code behind it in a row of its own, what needs a decision, then the next
planning.

- **Will it land.** Each open item gets a chance of finishing in the days left,
  from how long the board's finished items took in the last 90 days. The card
  counts the items that are done or likely. Under it, the items at risk or not
  started, by title, with their chance on the right: those that could still
  land with help, then those unlikely to land at all (under 20%). Each list is
  in the order the items need a decision: blocked or flagged first, then
  carried over from earlier sprints, then the largest estimate, then the most
  likely to finish. A list of five or more shows its first three and a link to
  the rest. Steerloom AI is given every sprint item, whatever the card lists.
- **Forecast record.** Once a quarter of the sprint has passed, the same
  forecast is made again at this point of each of the last sprints, from what
  the board knew then, and checked against how many of those items were done
  when that sprint was completed. The card says in how many it was within one
  item.
- **Since yesterday.** From the sprint's second day, one line says how the
  count of likely items changed since the same time yesterday (done items, when
  there is no forecast), and what finished, started, came in or went out. When
  the count fell and nothing moved, it says the days left ran out for those
  items. When yesterday was a Saturday or Sunday on the reader's clock, it
  compares with Friday and says "Since Friday". It is rebuilt from the board's
  history on every load; nothing is kept between visits.
- **Pace.** Once a quarter of the sprint has passed, the share of its items
  that are done is set against the same point of the last three to five
  sprints: behind, on or ahead of the usual pace. The comparison is with the
  team's own sprints, not a straight line.
- Steerloom AI is given the pace, what changed since yesterday and the forecast
  record, as item keys and numbers, with the rest of the Sprint tab's facts. It
  quotes the record when an answer rests on the forecast.
- **Blocked items.** A sprint item that is flagged, or linked as blocked by an
  item that is still open, says so on its row ("blocked by KEY", "flagged") and
  is raised first under **Needs a decision today**.
- **Past its end date.** A sprint that is still open in Jira a day or more after
  its end date reads "Ended N days ago · still open in Jira". It shows what is
  done and forecasts nothing until the sprint is completed in Jira.
- **Between sprints.** With no sprint running, the card shows how the last one
  ended: planned items finished, and what was carried over or left out.
- **Scope change and carry-over.** A sprint that changed after its first day
  (two items or more, and at least 15% of its plan), an item in its third
  sprint, and three or more items carried over are raised as decisions. A
  changed sprint is marked "At risk" only when added work is unlikely to finish.
- **Next planning.** The last sprints' chart: planned work that finished,
  planned work that did not, and work added. A board that estimates in story
  points gets these bars in points, each item at its estimate when the sprint
  ended; other boards count items. Added work is always counted in items,
  because it often has no estimate. The next sprint's plan stands after them as
  an outlined bar, red when it is above the most any of them finished, with a
  line at what the team usually finishes. Whether points predict time sits
  beside the chart: one row per estimate, or per range of estimates ("120–250
  pt") when a board's estimates are spread out, so that each row holds enough
  items.
- **What counts.** An item is done in the board's last column, as in Jira's
  sprint report; a column for dropped work behind it, such as Won't do, is
  passed over. It is not started in any column before the first that Jira
  counts as in progress (Backlog, Ready and the like), or the first column when
  the board has no status categories. Work closed as Won't Do, Duplicate and
  the like, by its resolution or by the name of its status, never counts as
  finished: it leaves the running sprint, counts as
  planned work that did not finish in a past one, and is left out of the
  forecast.

## Where work sits now

Beside the hero, **Where work sits now** shows the active items per measured
stage, with the ones past the usual limit in their own colour. Two lines read
the causes behind the symptoms. "12 started · 4 finished in the last 14 days"
counts items that entered the measured stages against items that left them for
good over the last two complete weeks; started turns amber when it outruns
finished. "The 19 items finished in this period spent their time here" puts a
share under each stage: of all the measured time those finished items took, the
part spent in that stage. It describes what normally happens to work on this
board, from items whose story is complete, not where today's items are.

When started outruns finished clearly (at least three more, half as many
again) and active work grew, the signal **Starting more than finishing** fires
with the decision it points at: finish before starting.

## Needed attention last week

Below the signals, **Needed attention last week** answers "did it move?". Steerloom
replays the briefing as it would have read seven days ago, from the same board
history and the same rules, and lists the items it named then: those past the
usual limit and those that had come back into the flow. For each one it says
what happened since: finished, moved to another column, still where it was,
went back or was cancelled. The headline counts how many moved within two days, and the last line compares the usual limit then with the usual limit
now. Nothing is recorded and nobody has to press anything; the section appears
as soon as the history reaches back a week and something was flagged then, and
stays away otherwise. It opens closed, showing only the headline; click it to
see the items, so a board where nothing moves does not fill the page. "Raise …
again" opens Steerloom AI with the items that have not moved.

## Aging work

**Aging work** includes every observed, non-archived item currently in the
selected stages, including items at age zero or without a completed P85
baseline. It respects item-type filters, but not the completed reporting window.
The Aging work selection also shows a distinct current-WIP count.

The hero shows up to six items past the usual limit. **Review all active
items** on it, or **Show these** in the headline, opens the full review in a
panel over the briefing. Search by key/status/stage and
filter by current stage or P85 comparison. Results are grouped by stage and
ordered oldest first; load more after each 50 results. Expand an item to see
observed status visits and open its source link.

Age rules:

- Accumulated age adds all measured visits, including re-entry.
- Current-stage age measures only the latest continuous visit to that stage.
  Status changes inside the same column do not reset stage age; leaving and
  returning does.
- Invalid and future events are excluded at snapshot time; repeated status
  records do not reset age.
- All ages use loadedAt and 24-hour calendar days, without business-day or
  holiday adjustments.
- P85 compares against completed history and does not prove a blocker or predict
  remaining time. Samples below ten observations carry a caution; no sample
  produces an explicit unavailable baseline.

Select up to five items and choose **Ask about selected work**, or use **What to raise
today** / **Summarise this period**. These actions open editable agent drafts;
they never send automatically. Selection remains when filtering, with a count of
selected items outside the visible results. **What to raise today** drafts include up to five
oldest active items and the total active count; selected-item drafts include
only the selected keys, current stages/statuses, and ages. Text is bounded to
the chat limit. Changing or refreshing the report clears this temporary
selection.

## Team service expectation

In **Adjust report**, optionally set a team service expectation: a calendar-day
threshold and the percentage of completions expected within it. It is saved per
dashboard and retained when switching review presets. Clear the days field to
disable it. Existing dashboards have no agreed expectation until configured.

The expectation panel reports completed attainment (observations at or below
the threshold divided by valid completed observations), alongside active items
already beyond the threshold. Active work never enters the completed
denominator. No completed sample means unavailable attainment, not zero or
success. Historical P85 is labeled separately; neither value predicts remaining
time. Expectations use accumulated time in measured stages, including repeat
visits and excluding time outside those stages. AI receives the validated team
expectation with the report scope; investigations remain read-only.

## Steerloom AI

Steerloom AI is optional and uses the workspace's own AI key (see
[AI key](providers.md#ai-key)). The demo and all metrics work without it.
A key can be added on the first page, before there is a board. Without one, the
panel shows the key form itself to owners and admins (the same form as the
workspace page's AI assistant card, in a compact layout), so a key can be
connected without leaving the briefing; once it is checked and saved the panel
turns into the chat. Members see who can add one.

Open **Ask Steerloom AI** from a generated report. It docks as a side panel on
the right, without dimming the page, so the dashboard stays readable and
clickable while you chat; on narrow screens it becomes a bottom sheet. Escape
(with focus in the chat) or minimize returns to the launcher; minimizing
preserves the conversation and any running investigation. An empty chat offers
starter questions; choosing one fills the message box without sending it. When
no key is connected, the chat explains that a workspace owner or admin can add
one.

It can explain metrics, compare periods, prioritize risks, investigate items on
the board, and continue natural follow-up conversations. Each answer builds on
the conversation instead of repeating the report's headline.

Answers lead with the answer in one sentence, its key phrase in bold, then only
the evidence and the one move that matter: facts in a sentence or two, why
something is late or stuck in three sentences (what it waits on now, the facts
that show it, who could do what), drafts with nothing around them. Questions
about the screen itself (why a card says what it says, what a number means)
are answered from the briefing, without reading the board. Only decisions get
a card with its reasons and options: what to raise or address first, whether a
sprint or its goal will be met, what to descope, what the last sprints mean for
the next planning. Under each answer, two buttons ask the questions it suggests
next. While it works, the panel says what the question is about ("Looking at
SHOP-231", "Looking at Sprint 24", "Following up"), then what it read, then
"Weighing 5 items". Copy leaves the bold markers out.

**Team notes** sit at the top of the chat: a few facts the AI should always
know about this team, such as "We don't run stand-ups", "Review limit is 4" or
"The API team is external". They are saved with the briefing (up to 1,500
characters), everyone in the workspace sees them, and owners and admins edit
them. The AI reads them with every question on that board as facts about the
team; they never override its rules on people and evidence.

Steerloom AI works as an agent on Jira, Trello and Azure DevOps boards. When
a question depends on what is in or happening to items (what an item is about,
who holds it, its latest comments, what changed and when, what blocks it, an
epic's children, work that has gone quiet), the model reads the board itself
with two read-only tools, a few calls at a time, and follows what it finds,
for example from a stuck item to the item blocking it:

- **Read items**: title, status, assignee, priority, type and dates for up to
  25 items; with detail, also the description, recent comments, other fields
  such as labels, the history of its changes, parent, children and links for up
  to 5. On Trello, detail adds the card description, checklists, comments, list
  moves and member changes; on Azure DevOps, the description, acceptance
  criteria, comments, the history of its changes and work item links.
- **Search items**: by words in the title, status or list, assignee (or
  unassigned), type or label, parent or epic, open or finished, and changed
  within or unchanged for a number of days. Searches stay inside the board's
  project and are built from these filters, never from text the model writes.

It reads without asking first: what it reads goes to the AI service you
connected, and nowhere else. The top of the panel says "Reads Jira when a
question needs it, read-only" (or Trello, or Azure DevOps) with **Turn off**
next to it, which also ends an answer being written. Turned off, answers come
from the report alone, on every board in this browser, until you turn it on
again. While it works, the panel shows what it is reading. When a question asks
about each item in a set, the assistant reads all of them, five in detail at a time. Each answer is
limited to eight rounds of reading, eight searches and 30 items read in
detail; when a limit stops it, the unread keys are listed once at the end.
Under each answer, the panel lists the items that were checked.

**What-if questions.** Ask what the sprint looks like without an item or with
one finished, when 40 items would be done, or how many are done by the end of
March, and Steerloom makes its own forecast again for that plan, in code. The AI
quotes the result and explains it; it does not work the numbers out itself. On a
running sprint the answer sets the items and points then likely done beside
today's. Each remaining item keeps its own chance: the forecast does not model
people being freed up by a change. On any board with a forecast it gives the
figures of the card **When will it be done?** for that number, that day or both
(see [Forecast](#forecast)). A what-if reads nothing from the board.

**Did we get better?** Ask it since any day ("Did we get better since 1
October?"), or for any two periods, and Steerloom compares them in code: items
finished a week, typical time and the time 85% stay within, each up, down or
[no clear change](#a-clear-change-or-not). Without an earlier period it takes
the equally long time just before or, when the finished work does not go back
that far, what there is of it, at least four weeks. With less than that, the
answer is that it is too early to tell. The AI explains the result
and does not judge it itself. An empty chat offers the question for the start
of the quarter when the board has the history for it, and asks how many items
will be finished by the end of the quarter when there is a forecast.

**What an answer rests on.** Steerloom checks this itself, whichever model
wrote the answer. On a card, a reason about an item nobody read is marked "Not
checked". Under an answer in plain words, an item it names that is not in the
briefing, the conversation or anything the assistant read gets one line: "Not
checked: KEY is not in this briefing or in what Steerloom AI read."

While an answer is being written, **Stop** ends it and puts the question back
in the box. When the model declines to answer, the panel says so.

A made-up team has no board behind it, so there Steerloom AI answers from the
briefing: it reads no items, and makes the forecast again and compares periods
as on your own boards.

Item keys in answers work like keys everywhere else in Steerloom: they link
to the item and show its title on hover, including items the assistant read
that are not in the briefing.

An AI service that refuses Steerloom's tools is detected on the first question.
One in OpenAI's style is then asked at its
[newer address](providers.md#openais-two-addresses), on the same host. Where
that does not help either, the earlier planner answers instead: it proposes one
bounded check (named keys, delayed work, outliers, re-entered items or a
stage), unless board reading is turned off. The panel then says **Limited
mode**: there is no board search, no pull-request lookup, no what-if forecast
and no comparing of periods. It also says why, and
[what helps](providers.md#limited-mode).

Neither the agent nor the planner writes its own JQL or WIQL, sees
credentials, or writes to the board. A busy or overloaded AI service (408,
429, 500, 502, 503, 504, 529) is asked again after 2 and then 6 seconds,
honouring `Retry-After`; a key with no quota left is not. A dropped
connection gets one more try.

The conversation is held in the page. Steerloom sends the latest 16 messages
plus a bounded recap of older turns. On the hosted site the conversation is
cleared on reload or report change.

On your own computer Steerloom also keeps the chat of the dashboard you have
open, in its own memory, while it runs: a reload, a refresh or another period
does not lose it. It is forgotten eight hours after its first question, when
you open another dashboard, clear the chat or sign out, and when Steerloom
stops. It is never written to a file, to the log or to the browser's storage.

AI receives a minimized report snapshot and bounded,
authorized provider evidence; credentials, emails, attachments, worklogs, and
arbitrary custom fields are excluded. The forecast's daily counts of finished
items, and for each finished item its day and its days in work, travel with the
snapshot as far as Steerloom's own server, for what-if questions and
comparisons. They are not written into the prompt. Model-service retention is governed by the configured enterprise
provider.

### Forecast

The card **When will it be done?** answers two questions, and both can be
changed in place:

- **The next 40 items: 85% likely by 14 Apr.** Type any number from 1 to 2,000.
  The card opens with as many items as are in progress now, and a link goes back
  to that number. A timeline shows the dates at 50%, 70%, 85% and 95%, or "over a
  year".
- **By 31 Mar: at least 34 items (85%), about 52 (50%).** Choose any day up to a
  year ahead; the first is the day after the board was read, counted in UTC. It
  opens with the end of the quarter, or of the next one when that is less than
  four weeks away.

The card opens the briefing when nothing else needs a decision. Otherwise it
stands below the signals, and the sentence under the headline gives its date
with a link to it.

**Everything the team finishes counts**, also work that starts later. The
forecast knows how many items get done, not which ones, so it never says when
one certain item or one project is done. **A single project usually takes
longer** than its number of items suggests, because the team finishes other work
in between. It was measured on four public trackers, with about 320 projects of
37 teams, each with at least five items open: on the 85% date for that number of
items, some of them were still open in 90 of 100 cases. Asking for more items, by
the project's share of the team's work, is no cure: such a date held in 60 of 100
cases.

**Copy forecast** puts both answers on the clipboard, with the team's name and
the day the board was read. It needs no AI key. What you type is not saved. On
your own computer, [a command](#in-terminal-or-powershell) prints the same text.

**Steerloom AI gives the same answers.** Ask it in your own words, such as "Can
we finish 40 items by 31 March?": Steerloom makes the calculation of the card,
and for a number and a day together also gives the chance in percent. The AI
explains the result and does not work it out itself.

**How it works.** Steerloom looks at how many items left the selected columns on
each calendar day of the last eight weeks (days with nothing finished count
too). It then plays the time ahead 10,000 times by drawing random days from that
history. "85% likely" means that 85 of 100 of these runs got there. The same
days are drawn for every question, so more items are never done earlier, and the
two answers agree. The same board data always gives the same forecast.

A team's pace does not stay the same for months. So in every run the team is
also somewhat quicker or slower than in those eight weeks: in two runs of three,
between two thirds and one and a half times as quick. One fixed number sets how
much, 0.4 for every team. It moves the 85% date for a few items by days and for
many items by weeks: on the made-up team Product delivery by about six days for
nine items and by about four weeks for 40. The 50% dates hardly move.

It was measured with the public finish dates of 30 product teams from 2022 to
2026: about 1,300 forecasts for past dates, each compared with what happened
next. Without that number the 85% dates held 78 times in 100 for 10 items and
73 times for 40; with it, 85 times for both. "At least so many items by a day"
held 84 to 88 times in 100, for days between two weeks and three months ahead.
A single team can be above or below that, so Steerloom also checks the forecast
on your own board.

**Has it been right on this board?** Steerloom makes the same forecast again at
up to twelve earlier dates, a week apart, from the board history as it was
then, and checks both 85% claims against what happened next: did at least that
many items finish in the following 14 days, and were as many items as were in
progress then, whichever they were, finished by the 85% date. An 85% claim
should hold about 85% of the time.
Ask Steerloom AI whether the forecast can be trusted and it answers with these
counts. When either claim held less than 70% of the time, it says the forecast
has been too hopeful on this board; with fewer than six checks it says there is
not enough history to judge. The checked periods overlap, so the result is a
direction, not a precise rate. Nothing on the dashboard changes because of it.

What it means and what it does not:

- It assumes that the time ahead looks roughly like the last eight weeks.
  Holidays, people who join or leave, and a shift in the kind of work are not
  known to it.
- It counts items, not size, and does not know which items are blocked or
  waiting on someone else.
- It is a range, not a promise. Plan against the 85% date when a commitment
  matters; the 50% date is a coin flip.
- With too little history, fewer than 14 days or fewer than 10 finished items in
  the last eight weeks, the card says so and gives no date.

### Why the date moved

When the 85% date moved by more than time alone moves it, the forecast card
says what it was and why: "Was 1 Jan on Friday: 3 more items are in progress."
**Copy briefing** and `steerloom brief` say the same.

Steerloom finds the reason in code. It makes the forecast again with only the
work in progress changed, then with only the pace changed, and counts the days
each one brings. It names what brought at least a quarter of the move and can be
seen on the board: more or fewer items in progress, more or fewer items finished
lately. "Fewer items finished lately" is said only when the last week, or each of
the last few, was below a usual week of this team. The forecast's pace also falls
when a strong week becomes too old to count; that is not called a slowdown. When
nothing stands out, it names none. What is behind it, such as a holiday, the
board does not say.

When the date slipped, the link on the card asks Steerloom AI **what would win
the days back**. It has the days each reason brought, and can make the forecast
again for fewer items.

## Metric definitions

| Metric                 | Meaning                                                                         |
| ---------------------- | ------------------------------------------------------------------------------- |
| Cycle time             | Calendar time accumulated across visits to selected columns.                    |
| Completed observations | Tickets whose latest qualifying exit is in the period; current WIP is excluded. |
| Median                 | Middle completed cycle time.                                                    |
| P85                    | Time within which approximately 85% completed.                                  |
| Exit throughput        | Qualifying exits divided by weeks in the selected period.                       |
| Delayed WIP            | Current work older than the usual limit (completed-ticket P85).                 |

- **What counts as finished.** Columns are read in board order. An item is
  finished when it moves past the last selected column (for example into
  Testing or Done). Moving back before the first selected column (To do) is
  "returned": neither finished nor in progress. An unselected column between
  selected ones (for example Blocked) pauses the clock: the item stays in
  progress, but that time does not count. Statuses that are not on the board
  follow their Jira category (Done = finished, To Do = returned, In Progress =
  paused). Logic: `src/lib/statistics/journey.ts`.
- **Cancelled work is not delivered.** Items that finish with a Jira resolution
  such as Won't Do, Won't Fix, Duplicate, Cannot Reproduce, Declined, Rejected,
  Cancelled, Abandoned, Obsolete, Invalid or Not a Bug are left out of cycle
  time and throughput and counted on the data checks.
- **Rework.** An item that moves back from a later column into a selected one
  re-enters the flow and is flagged; it counts once, on its latest finish, and
  its cycle time adds every visit. Earlier weeks can lose that item when it is
  reopened.
- **Sub-tasks and epics** are left out unless their types are chosen under
  Item types, so parts and containers of work do not double-count it.
- **Impossible dates.** An item with a date in its history before 1900 or in
  the future is left out, and a note says how many were.
- **Trello** cards archived while still in a selected or paused list count as
  removed, not finished.
- Period comparisons are descriptive and do not prove causation.
- Historical P85 uses linear interpolation at sorted-sample index
  `0.85 × (n − 1)`; small samples may not have exactly 85% of observations below
  that threshold.
- Weekly throughput includes zero-completion UTC weeks (Monday starts). Fixed
  periods include every intersecting week; boundary weeks may be partial and
  only count exits in the report window. The headline weekly rate remains
  completed items divided by selected days times seven.
- All-history charts span the first to last observed completion and do not imply
  coverage outside that span. Throughput uses straight segments to avoid
  suggesting interpolated activity.
- Trello supports current WIP, cycle-time trends, and throughput, but not
  period-end WIP comparisons; see [Trello history](providers.md#history-limits).
