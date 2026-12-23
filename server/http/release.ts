/*
 * The version of Steerloom this build is, and what is new in it. The hosted
 * site serves it at /api/hosted/version; installed copies carry the version
 * they were built with and compare it with that answer to offer an update.
 *
 * Raise the version (YYYY.MM.DD, with .2, .3 … for more releases that day)
 * when a change is worth installing, and say what is new in plain words.
 */
export const RELEASE = {
  version: '2026.12.23',
  notes: [
    'Copy for Teams, on the briefing and the Sprint tab: one click copies what needs a decision and the forecast as a short message with linked item keys. No AI key needed, nothing is sent, nobody is named',
    'On your own computer Steerloom never asks you to sign in. The automatic session lasts while you use it and ends after 30 days without use; then it says to run steerloom again',
    'Updating: Steerloom shows the update command and never installs anything itself. The “Update now” button and the code behind it are gone',
    'Steerloom AI: looking up the pull requests already in the briefing asks no permission, since nothing is read from the board',
    'Removing a dashboard asks first, and says what goes: its settings and team notes. The board is never changed',
    'The Figma card is hidden, since the briefing does not show design work yet. A token saved earlier can still be removed',
    'The package carries the licence texts of the two fonts it bundles, Inter and Sora, as FONTS-LICENSE.txt. The app serves them at /fonts-license.txt',
    'Steerloom AI answers what-if questions from a forecast made again in code: the sprint without an item or with one finished, or the finish dates for a different number of items. It quotes those numbers and asks no permission, since nothing is read from the board',
    'Steerloom AI: under an answer in plain words, a line says when it names an item that was not in the briefing or in anything it read. The check is Steerloom’s own, so it holds for every AI model',
    'Steerloom AI: Stop ends an answer and puts the question back in the box. When the model declines to answer, the panel says so',
    'Team notes hold up to 1,500 characters',
    'Sprint tab: a long list of open items shows the three that most need a decision first: blocked or flagged, then carried over, then the largest. “Show all” opens the rest. Steerloom AI is still given every sprint item',
    'Sprint tab: its question buttons put their own short words in the chat, as on the flow briefing',
    'Updating: the update notice shows the same command as the website again: the newest version, with install scripts off',
    'Steerloom AI answers in fewer words: a card only for decisions, two or three sentences for the rest, and two suggested next questions as buttons under each answer',
    'Steerloom AI says what it is looking at while it works, on every board: the item, the sprint, or that it is following up',
    'Questions about the screen, such as why a card says what it says, are answered from the briefing without reading the board',
    'Sprint tab: “Do your points predict time?” shows ranges of estimates when they are spread out, instead of no rows',
    'Install page: one guide for Mac and Windows, with a walkthrough that copies, pastes and ends on the sample briefing',
    'Updating: the command names the exact version, with install scripts off. STEERLOOM_UPDATE_CHECK=off in .env.local stops the hourly version check',
    'The open demo’s recorded Steerloom AI answers are new, for both teams',
    'Steerloom AI knows how far to trust the Sprint tab’s forecast: how close it came at this point of the last sprints. It quotes it when an answer rests on the forecast',
    'The open demo’s Scrum team: its recorded Steerloom AI answers are new',
    'Sprint tab: laid out as the flow briefing. The sprint first, its code in a row of its own, what needs a decision, then the next planning',
    'Sprint tab: items at risk show their titles and their chance on the right, split into those that could still land and those unlikely to land',
    'Sprint tab: a line says how close the forecast came at this point of the last sprints',
    'Sprint tab: the next sprint’s plan is the last bar of the sprints chart, red when it is above anything the team has finished, with a line at what it usually finishes',
    'Sprint tab: between sprints, the card shows how the last sprint ended: what finished, what carried over, what was left out',
    'Installing: the install page explains a network error and offers the package file instead, and “steerloom” warns when Node.js is older than 22',
    'Sprint tab: columns before work starts, such as Backlog and Ready, count as not started, and work closed as Won’t Do never counts as finished',
    'Sprint tab: “Open the sprint in Jira” is in the ⋯ menu',
    'Sprint tab: a “Since yesterday” line says how the forecast moved and why: what finished, started, came in or went out, or that time ran out for items nothing happened to. After a weekend it compares with Friday',
    'Sprint tab: a pace line sets how much of the sprint is done against the same point of the team’s last sprints: behind, on or ahead of the usual pace',
    'Steerloom AI is given both, and uses them for “What to raise today”',
    'Sprint tab: the “85% confident of at least N” line is gone; the headline already says it',
    'The open demo’s Scrum team: its blocked item shows as blocked, and its recorded Steerloom AI answers are new',
    'Sprint tab: a sprint item that is flagged in Jira, or linked as blocked by an item that is still open, says so on its row. Blocked sprint items come first under “Needs a decision today”',
    'Sprint tab: a sprint that is past its end date and still open in Jira reads “Ended N days ago”. It shows what is done, and no longer marks every open item as at risk',
    'Sprint tab: a board that runs several sprints at once gets a tab for each. Steerloom showed only the first',
    'Sprint tab: on boards that estimate in story points, the last sprints’ chart is in points, so its bars compare with the planning check under it',
    'Sprint tab: a sprint that changed after it started is marked “At risk” when added work is unlikely to finish. The time the board was read is shown beside the tabs',
    'Maintenance release: a development tool is updated. Nothing changes in the app',
    'Steerloom now installs with npm: “npm install -g steerloom”, then “steerloom”. It uses the Node.js already on your computer; no script is downloaded and run, and the package has no dependencies and no install scripts',
    'New commands: steerloom (start), steerloom stop, steerloom status and steerloom uninstall. No icon is added, and your boards and settings live in a .steerloom folder in your home folder',
    'Coming from an earlier install: install with npm and run “steerloom”. It brings your boards, connections and settings along and removes the earlier icon',
    'Each release carries the package as a file (steerloom.tgz) with its SHA-256 and a signed build record, to check and install without the npm registry',
    'The install scripts are no longer offered or published',
    'Steerloom sends tokens and keys only over HTTPS: it refuses a plain http address for Azure DevOps or a company AI endpoint (http stays possible for a model on this computer), including settings saved earlier',
    'GitHub and Figma tokens are never forwarded if those services answer with a redirect',
    'Update backups no longer include the key that decrypts saved connections, or .env.local, so a backup alone reveals no token',
    'Each release carries a signed record that GitHub built its files from this repository; LOCAL-SETUP.md shows IT how to check it and approve one exact release',
    'Opening Steerloom from its icon signs you in through a page in your own Steerloom folder: the sign-in code no longer appears in a web address or a command line, and it works once, for two minutes',
    'Windows: stop-steerloom asks Steerloom to stop itself, without PowerShell',
    'For company computers: LOCAL-SETUP.md shows how to download the installer, check its SHA-256 against the release page, and then run it. Every release lists the SHA-256 of each file',
    'Windows: the Steerloom icon starts Steerloom directly, with no script or command prompt in between. Install again with the command to get the new icons',
    'Windows: Steerloom opens its window by starting Edge or Chrome directly, without the command prompt',
    'When Steerloom cannot start, for example because its port is taken, it says why in the browser window instead of a system dialog',
    'Installed app: “Update now” no longer starts the installer through a shell, which could set off security alerts on company computers. Steerloom downloads the new version itself, checks it against the release, and restarts with it; this page reconnects by itself. If the new version does not start, the previous one comes back',
    'The local app now installs and updates from Steerloom’s GitHub releases, which company networks reach more often than steerloom.app. The install command no longer expires',
    'Update this once with the command from “Update available” (paste it into Terminal or PowerShell): the button in the version you have now still uses the old way',
    'STEERLOOM_SELF_UPDATE=off in .env.local keeps updates to the pasted command',
    'Flow briefing: the signals under “Needs a decision today” come most important first, board and code together. Blocked work and work in progress now come before patterns in finished work; the first three are the ones that matter most',
    'Flow briefing on Jira: a new signal, “N active items are blocked”, for work in progress that is flagged in Jira or linked as blocked by an item that is still open, with what each one waits on',
    'Steerloom AI can say whether the forecast has been right on your board: the same forecast made again at earlier dates and checked against what happened next',
    'Steerloom AI keeps story points and items apart. It gets each sprint’s planned points beside its finished points, and no longer sets points against a number of items',
    'Steerloom AI reads work carried into a later sprint as a plan larger than what gets finished, and recommends a smaller plan. It used to call it churn and recommend a scope freeze',
    'Answers use plain words where the AI copied Steerloom’s internal names, such as “carried over” for carriedOver, in plain answers as well as in cards. Times under a day read as hours',
    'A draft is the message alone, with nothing before or after it',
    'On a board without sprints, Steerloom AI no longer speaks of sprints',
    'A ticket comment addressed to an AI assistant is set aside, and what it says about a person is not repeated',
    'The open demo: both teams’ recorded Steerloom AI answers are new',
    'Flow briefing: Steerloom AI knows where the time goes. It gets each stage’s share of finished work’s time, the same number the briefing shows as “40% of time”',
    'Flow briefing: Steerloom AI knows “Flagged last week”: what the briefing named a week ago, and whether each item finished, moved, still waits or went back',
    'The Ask AI buttons ask one short question. The chat shows that question, where it used to show Steerloom’s own instructions and a block of data as if you had typed them',
    'Steerloom AI can recommend a change to how the board works, such as a limit on a stage, with the number that should move. Such options were being removed for not naming a ticket',
    'The open demo: both teams’ recorded Steerloom AI answers are new',
    'Sprint tab: a sprint is as long as its dates in Jira say. Four weeks are 28 days, where Steerloom showed 29',
    'Sprint tab: unfinished work is told apart by where it went. Work that continued in a later sprint is carried over, whether Jira moved it when the sprint was completed or someone took it out and added it to the next sprint. Only work taken out for good counts as removed. Click a sprint in the chart to see both lists',
    'Steerloom AI reads carried-over work as a plan larger than what gets finished, not as a change of scope, and says how much of each sprint was carried over and how much went back to the backlog',
    'The open demo’s Scrum team: its recorded Steerloom AI answers are new, with the reasons and options the Sprint tab questions now get',
    'Sprint tab: “What to descope” no longer fails with “Enter a valid AI chat request” on a large sprint or a long goal. The questions the Sprint tab asks Steerloom AI are now one sentence; the sprint’s facts travel with the briefing',
    'Steerloom AI: an answer about the last sprints keeps its reasons. They were being removed because they named sprints instead of items, which left a thin answer',
    'Steerloom AI offers changes to the next planning as options you can weigh, each with the number that should move in the next sprint',
    'Steerloom AI is no longer sent to read old items when its answer rests on the sprint numbers alone. When an answer names items it has not read, it is sent to read exactly those',
    'A long sprint goal, sprint name or status can no longer make AI questions on that board fail',
    'Steerloom AI costs less per question with a Claude key: the briefing and the conversation so far are kept by the provider between steps and read back at a fraction of the price',
    'Steerloom AI gives Claude and Gemini models more room to think, so a long investigation no longer runs out and starts over',
    'Steerloom AI reads several items from the board side by side: the same reads, a shorter wait',
    'When the AI provider is busy or over its rate limit, Steerloom waits a moment and asks again instead of failing',
    'On steerloom.app, a long answer no longer loses its connection while the model is thinking',
    'The app’s log notes what each AI answer took (time, requests, tokens, board reads), in counts only: never the question, the answer or an item',
    'The open demo has two teams: a Kanban team and a Scrum team, with a switch at the top (or steerloom.app/?demo=1&team=scrum). The Scrum team’s Sprint tab answers its questions with recorded Steerloom AI answers, as the Kanban demo does',
    'Sprint tab: sprint days are calendar days, like every other number in Steerloom (“day 10 of 14”), and items added mid-sprint say on which day',
    'Steerloom AI chat accepts item keys from every project on the board, as the assistant already reads them',
    'Sprint tab: “What to raise today”, the same wording as the briefing',
    'Sprint tab: the next sprint’s plan sits under the chart of the last sprints, and shows only when the next sprint is planned in Jira',
    'Sprint tab: ask Steerloom AI what the last sprints tell you, for the next planning',
    'Steerloom AI: sprint questions such as “Will we meet the goal?” answer as a card, the verdict and next step first and the reasoning on demand; long plain answers show their opening, with the rest one click away',
    'Steerloom AI knows the Sprint tab: the running sprint, each item’s chance, scope changes, rolled-over work, the planning check and whether points predict time',
    'Steerloom AI reads items from every project on a board that spans several, not only the connected project',
    'Sprint tab: ask Steerloom AI what to raise today, whether the sprint will meet its goal, and what to descope',
    'Steerloom AI treats velocity as the team’s own planning range, never a target or a comparison, and does not read small estimates as small work where points do not predict time',
    'Sprint tab: the forecast card groups items like the code card, one chip each: at risk, not started, in progress, on track, done. Items at risk and not started are listed under it; choose a group to list its items instead',
    'Sprint tab: work that went back to the backlog is aged from when it was picked up again, so ages and the forecast are not stretched by an old start',
    'Sprint tab: “Do your points predict time?” scales to what most items take, and the code card says so plainly when no branch or pull request names the sprint’s items',
    'Boards that show work from several Jira projects now load all of it, not only the connected project’s items',
    'Sprint tab: items added on a sprint’s first day count as planned, and the plan is read from when the sprint was really started',
    'Sprint tab: the forecast learns from items that went from started to done, whatever the briefing’s measured stages; with too little history it shows what is done instead of calling open work on track',
    'Sprint tab: the planning check and “Do your points predict time?” always show on boards that estimate in points, and say what they still need when there is not enough to go on yet',
    'Scrum boards open on a Sprint tab: how many sprint items are likely done by the end, each open item’s chance, and the code behind them from GitHub. Kanban boards keep the flow briefing; it stays one click away on Scrum boards too',
    'Sprint decisions: work added or removed after the sprint started, and items that keep rolling into the next sprint',
    'Planning check: the next sprint’s points against what the team finished in its last sprints, and whether the board’s story points actually predict how long work takes',
    'The last five sprints, planned against finished, in the same chart as items finished each week: hover a sprint for its numbers, click it to pin its items',
    'On steerloom.app, Jira projects connected before this release ask to be connected again once to show sprints; it updates the existing connection',
    'The open demo: Steerloom AI answers its starter questions and the dashboard’s Ask AI buttons, replaying answers the real assistant gave on the demo board, with no account or AI key needed',
    'The demo board reads like a real team: owners, comments, a blocker from another team, and work in Review',
    'Steerloom AI answers no longer slide sideways and cut off text at the panel’s edges',
    'Where work sits now: each stage’s percentage says it is the share of finished items’ time (“40% of time”), not of today’s items',
    'GitHub: connecting now shows why pull requests do not link to the board: the key only in the description or commits, a bare number, a bot, or nothing',
    'Company AI gateways: Claude on Google Vertex AI now connects. Enter the gateway’s Google address and a Claude model, or paste your AI team’s example request',
    'Every briefing shows all its numbers: cycle time, the usual limit, throughput, their trends and the late work. The Daily and Weekly choice, which hid some of them, is gone',
    'Security hardening after a full review: a saved AI key is never sent to a new endpoint address without being typed again, and answers from boards and AI services are size-limited',
    'A new password can only be chosen from the reset link in your email, and wrong guesses from elsewhere no longer lock you out of your account',
    'On your computer: the link that signs you in from the app icon works once, update checks answer only to Steerloom’s own page, and update backups leave out sign-in files',
    'The installer never replaces a folder named “node” that is not Steerloom’s own',
    'Update from inside Steerloom: “Update now” does it in one click, saves a copy of your boards and settings first, and reopens by itself. No terminal',
    'A shorter briefing header: each fact once, with the detail one hover away',
    '“Ask AI” and the Steerloom mark now start every link that opens Steerloom AI',
    'A first briefing starts from the stages your Jira marks as in progress, whatever they are called; on other boards, from the columns between the first and the last instead of the backlog',
    'One unexpected error no longer closes Steerloom: it is logged and the app keeps running',
    'The hosted site limits how much one account can ask in an hour, so one busy account cannot slow it for everyone or run up a workspace’s AI bill',
    'A Jira or Trello connection that fails on its way back now says so, instead of returning you to step one without a word',
    'Connecting Jira asks for the link first; token fields appear only when your Jira needs them',
    'Steerloom AI says up front that it needs an AI key of your own, and that a ChatGPT or Claude subscription does not include one',
    'Sign-in is better protected against repeated attempts, and the library Steerloom uses to reach your board and AI service is updated',
    'Steerloom AI with an Anthropic key answers questions that read the board again, instead of stopping with “each thinking block must contain thinking”',
    'Boards behind a company VPN load reliably: a Jira or GitHub request the network cuts off or leaves unanswered is tried again, instead of failing the whole board',
    'Items with no branch or pull request naming them now read “no linked code”: the code may exist under another name, so Steerloom no longer says there is none',
    'GitHub: failing checks show on the item (“approved, checks fail”), and a signal names approved work held only by a red build',
    'A signal when approved pull requests wait days to be merged; pull requests untouched for a month count as abandoned, not waiting',
    'Large pull requests: when changes over 400 lines take at least twice as long to merge, the briefing shows how much longer, from your own history',
    'Steerloom AI knows each pull request’s size and build result, names failing checks as a cause only when the timing fits, and writes item keys in full, one point per sentence',
    'The demo board shows a fictional code trail, so the open demo shows the GitHub view without a token: code notes on late items, the Code box and its signals',
    'A new cut of the film: Steerloom AI investigates the board and the code, and shows its reasoning',
    'Answer cards name the right source when a fact cites a pull request, and read more naturally',
    'Steerloom AI answers appear as they are written: the verdict and next step first, the checked reasons and options when it finishes',
    'A new Steerloom logo and app icon: a ticket moving from one stack to the next on a board. It also marks every place you can ask Steerloom AI',
    'Answer cards always weigh two or three options, so you choose the way forward',
    'Why and what-to-do questions get an answer card: the verdict and the next step first, the reasoning one click away, with what supports it, what was ruled out and the options weighed',
    'Steerloom checks each card before you see it: claims about items it did not read are marked, vague options are removed, and the confidence shows which sources agree',
    'While Steerloom AI works, a short running log shows what it reads and what it is doing now',
    'Copy any answer from the icon in its corner',
    'Steerloom AI sees the whole board when you ask a broad question: what to raise today, where the board and the code disagree, whether review is the bottleneck; blockers come first',
    'When nothing on the board explains a delay, Steerloom AI says so and asks, instead of guessing; an item that is not on the board gets a one-line answer',
    'Steerloom AI answers end with a clear “Next step”, in the board’s words',
    'While Steerloom AI works, it shows what it has done so far: each read, from which system, and what it rests on while it weighs the answer',
    'Steerloom AI reads an item’s whole code trail when you ask about it: branch, pull requests and review timing, from what Steerloom already loaded; nothing is written to GitHub',
    'Steerloom AI answers end on a full sentence, name a single item once, and suggest asking its owner rather than assuming who wrote the code',
    'GitHub as one code trail: branch, commits, pull request, review and merge read together, so each item says “no code yet”, “coding”, “no first look”, “approved” or “merged”, and “quiet” when nothing has moved for a week',
    'The Code box groups every active item by what its code says, and lists where the board and the code disagree; Steerloom AI reasons over the same trail',
    'GitHub reads go through company proxies more reliably, and say plainly when GitHub cannot be reached',
    'Code review, from GitHub: a box under “Where work sits now” shows what the review stage holds today, grouped by where each pull request stands; choose a group to see its items and ask Steerloom AI about them',
    'Status lines say only what GitHub adds to the board, in a short label (“PR quiet 101d”), with the full sentence on hover',
    'The At risk box shows as many late items as fit, and crowded stage columns stay visible',
    'GitHub repositories are set on the GitHub card, next to the token, and checked when you save: each shows how many pull requests it had and how many name an item key',
    'GitHub tokens: Steerloom only ever sends read queries, refuses classic tokens with more than “repo” or without an expiry, and shows when the token expires',
    'When the company network answers instead of Jira, Steerloom now says the likely cause: the company’s proxy tool is missing on this computer',
    'GitHub: connect it on the workspace page and the briefing shows where each item’s pull request stands, what happens inside Review, and when reviews are the real queue',
    'Steerloom AI reads pull requests next to the board: where an item’s time really went, and where the board and the code disagree',
    'Company Jira on a proxied laptop: Steerloom now skips the proxy for the addresses your computer does, so an internal Jira no longer answers with a web page',
    'Daily and weekly reviews read the same 90 days, so an item is late in both or in neither',
    'Work in a “Won’t do” or “Cancelled” column no longer counts as finished, so throughput and cycle time may shift slightly',
    'Ask Steerloom AI how a number is calculated and it answers with the formula and your numbers',
    'Plainer signals: what the board shows, without guessing why',
    '“Flagged last week” opens closed, with the headline only; click it to see the items',
    'Causes next to symptoms: “Where work sits now” shows started against finished and where finished work spent its time per stage; a new signal fires when the team starts more than it finishes',
    'Signals are one-line rows: what fired, which items, why, and what to do, with the pile-up signal back in the list',
    '“Flagged last week”: what the briefing named seven days ago and what happened to each item since, replayed from the board history',
    '“How it’s calculated” in plain words: what each number means, how it was read off your items, and which items set it',
    'The close button stays in view while a dialog scrolls',
    'The fictional “Investigation preview” inside Active work is gone; Ask Steerloom AI does the real investigation',
    'The demo board now has six months of believable history: a slow start, a faster recent quarter, and trends with something to compare against',
    'A simpler briefing: each fact once, the trend at a glance, every active item one click away',
    'Ask Steerloom AI: “What to raise today” and “Summarise this period” replace the stand-up and weekly review buttons',
    'Steerloom AI coaches in short: why work is stuck and who it waits on, from the tickets',
    'It reads the board itself on Jira, Trello and Azure DevOps; you allow it once, for every board',
    'Item keys in its answers show their titles and open the item',
  ],
} as const

export interface ReleaseInfo {
  version: string
  notes: string[]
}

/** Compares YYYY.MM.DD[.n] versions; positive when a is newer. */
export function compareVersions(a: string, b: string): number {
  const parts = (value: string) => value.split('.').map((part) => Number(part))
  const left = parts(a)
  const right = parts(b)
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0)
    if (difference) return difference
  }
  return 0
}

/**
 * A release's latest.json, checked before it is shown: its version and its
 * notes. Anything else in it, such as where a package file is, is not read.
 */
export function readRelease(value: unknown): ReleaseInfo | null {
  if (!value || typeof value !== 'object') return null
  const { version, notes } = value as { version?: unknown; notes?: unknown }
  if (
    typeof version !== 'string' ||
    !/^\d{4}\.\d{1,2}\.\d{1,2}(?:\.\d{1,3})?$/.test(version)
  )
    return null
  return {
    version,
    notes: Array.isArray(notes)
      ? notes
          .filter((note): note is string => typeof note === 'string')
          .map((note) => note.slice(0, 200))
          .slice(0, 6)
      : [],
  }
}
