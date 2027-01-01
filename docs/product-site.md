# Product pages, local package and identity

The public landing page, the local setup page, the downloadable local package,
the design preview route, and the Steerloom visual identity.

## Landing page and sign-in

Signed-out visitors to the hosted site (`/?hosted=1`) see a short product page
(`src/features/workspace/landing/LandingPage.tsx`) in the same light glass
style as the signed-in app: the headline revealed word by word, a pain-led
subhead and audience line, two buttons (**Get started**, **See the live demo**)
and one line under them: free and open source, runs on your own computer, no
account. Then the film card
(`HeroFilm.tsx`, see below), then **Three teams. One needs you first.**
(`TeamsSection.tsx`): the opening screen of a person's own copy, with the app's
own cards (`TeamFace.tsx`) and three made-up teams, and a link to the same screen
in the open demo (`/?demo=1&team=all`). What the cards say is held to the
program's words by a test. Then one showcase
(`src/features/workspace/landing/CapabilityShowcase.tsx`) that cycles through
three animated stories: work piling up in a stage, noise collapsing into three
findings, and a forecast settling on its date. Below it, the page alternates
light, dark and saturated sections:

- **Metrics bento** (`MetricsBento.tsx`): six tiles with a big example number
  that counts up, a one-line definition and a mini animation. The forecast tile
  is twice the size and answers the question people ask. In "The next [9]
  items: 85% likely by …" somebody types 40, and the date moves along an axis
  to its new place; the line below asks it the other way round ("By [day]: at
  least 34 items (85%), about 53 (50%)"). It plays once on screen and rests on
  the later date, which is all that reduced motion shows. "How it's
  calculated" flips a tile to its formula.
- **Assistant** (`AssistantSection.tsx`): a short pitch beside a product
  window ("Briefing · Mobile team"): a muted mini board and the docked
  assistant. A question types in, the answer streams, and each evidence chip
  lights up its source on the board (Review column glow, then API-212 with a
  dashed connector). Three questions take turns, and none names an AI service:
  which ones a person can connect is said once, in the text. "See enterprise
  setup" says where a company's own endpoint goes, in place.
- **One command** (`CommandSection.tsx`): a command window beside the three
  things that can be added to the command. The briefing of the board
  "Checkout" is asked for as this visitor would type it, then its lines land
  one by one, the forecast last. The window looks like the visitor's own
  (PowerShell when the browser reports Windows). The board is made up; the
  words are the program's own, held by a test.
- **Trust band** (`TrustSection.tsx`): full-width light blue-to-lavender band
  with three glass cards and animated line icons (lock, receipt, cloud/server
  switch).
- **Closing call to action** (`ClosingCta.tsx`): the most saturated block, a
  "Run it on your computer" button and a briefing card peeking up from the
  bottom.

**Where the buttons lead.** Every "Get started", the button of the assistant
section, the closing button and the open demo's button open the page **Run it
on your computer**. The addresses stand in one file
(`src/lib/workspace/site-links.ts`), and `GET_STARTED` there moves them all in
one line. The top bar has GitHub, a quiet **Sign in** and that one button; a
hosted account is created from the sign-in page.

**Dates count from today** (`from-today.ts`), so no example shows a day that has
passed. All forecasts on the page are about one made-up team that finishes
about four items a week: the figures stand in the same file, and a test holds
them to each other.

**The film** (`HeroFilm.tsx`, `FilmPlayer.tsx`): the hero carries a small
tilted film card: a product window showing a poster frame from the film
(`public/video/loomy-poster-7.jpg`), a play button, and two labels overlapping
its edges. A soft thread ribbon draws in once behind the card. Clicking the
card opens the film in a modal player with sound and captions, closed by
Escape, the close button or a click outside; focus returns to the card.

The film itself ("Loomy", about 81 seconds) follows a delivery lead, drawn as
a small blue dot character called Loomy, through a week in a team working with
agentic AI: faster code,
work piling up in review, hours of digging, then the real Steerloom screens
(recorded from the local demo with Playwright) and a genuine Steerloom AI
answer. It is produced outside this repository, in the
claude-code-video-toolkit project `projects/steerloom-film` (branch
`steerloom`), which renders `public/video/loomy-film-7.mp4`, the `.vtt`
captions and the poster. The voiceover never speaks numbers; the only figures
on screen are the demo board's, under a "Demo data" note.

Sections reveal once when scrolled into view (`reveal.ts`). Every example
number is illustrative, never real data; the forecast copy matches the product
(10,000 simulations over the last 8 weeks).

The showcase advances every 6 seconds; the line beside the active tab fills as
its timer, hovering the card or focusing inside pauses it, and clicking a tab
restarts it. It only starts once on screen. Every timing lives in the `TIMING`
object at the top of `CapabilityShowcase.tsx`. With reduced motion the tabs do
not advance on their own and panels show their finished state with a fade.
On phones the tabs become a row of pills above the card.

Pages are chosen with `?page=`:

| URL                      | Shows                                                                            |
| ------------------------ | -------------------------------------------------------------------------------- |
| `/?hosted=1`             | Landing page (signed out) or your workspaces (signed in)                         |
| `/?hosted=1&page=signin` | Sign-in card, or "Accounts are paused" while the account service does not answer |
| `/?hosted=1&page=signup` | The same in create-account mode                                                  |
| `/?hosted=1&page=local`  | The page "Run it on your computer"; no account needed. Where "Get started" leads |

How the site notices that accounts are paused is described in
[launch setup](launch.md#when-the-account-service-is-away). The landing page and
the page "Run it on your computer" never wait for the account service.

After sign-in people go straight to their workspaces; "Run Steerloom on your
computer" on the workspaces card opens the local setup page. A local
installation (`127.0.0.1`) never shows the landing page.

## Local setup page

The local setup page uses the same light theme as the rest of the app (it
follows the theme toggle). It is kept bare: a heading and two sentences, then

1. **First, Node.js 22 or newer**: one strip saying where it comes from (the
   company software catalogue, or nodejs.org), with a link to the
   [facts for a software request](software-request.md) for people in a company.
2. **Install and start**, the main section: four steps (open the command
   window, check Node.js, install, start), each a title and its command, beside
   a demonstration of what the command window shows. It plays by itself while
   it is on screen and starts over at the end, with a small pause control;
   choosing a step plays that step and rests on its result. Under it one line
   says what the step should show; "Something else?" opens what to do
   otherwise. The page opens on the visitor's own system and can be switched
   between **Mac or Linux** and **Windows**: how to open the window, the
   commands, the look of the demonstration and the help all follow. Each
   command is copied from its step, whose Copy button lights up, pasted whole
   and run with Enter; npm's spinner turns while it installs; at the end the
   browser opens, the pointer picks the demo and its three teams come up, the
   first one's number counting up. It is an illustration
   (`src/features/workspace/local/install-guide.ts`): nothing runs, and with
   reduced motion it does not play: each step shows its finished scene.
3. **After the install**, one closed row: the commands to start, print a
   briefing or a weekly status, stop, update and remove, and where the package comes from (the
   npm page, and the package file for installing without the registry).
4. **How local works**: the data path, what stays in memory, and what an AI the
   person connects gets.

**The commands** come from one file (`src/lib/workspace/install-commands.ts`)
and have to work on an ordinary computer:

| System       | Install                                      | Start                    | Why                                                                                                           |
| ------------ | -------------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------- |
| Mac or Linux | `npm install -g --prefix ~/.local steerloom` | `~/.local/bin/steerloom` | After the installer from nodejs.org, npm's own folder belongs to the administrator. This one is the person's. |
| Windows      | `npm.cmd install -g steerloom`               | `steerloom.cmd`          | On an ordinary PC PowerShell runs no script files, so it refuses `npm.ps1` and `steerloom.ps1`.               |

One line under the install command says so, and on a Mac or Linux switches to
the short commands, for a Node.js from Homebrew or nvm. Every later command on
the page has the form of the first. What the program and the app print has the
form that works for that copy (`server/local/command-form.ts`): it looks at
where the program lies and at the PATH.

Each release (`.github/workflows/release-local.yml`, on a raised
`RELEASE.version`) publishes the package to npm and attaches it to the GitHub
release as `steerloom.tgz`, with `latest.json` and the package for copies set
up before npm. No
script is offered: commands from before, with a `?t=` link to steerloom.app,
are answered with "expired". No account is needed. Someone stuck at a
step can open the feedback form from "Something else?", started with the step
and the operating system.

Nothing on the landing page or on this one reads a board or calls an AI
service: every example is drawn by the page itself.

## Local package

The local app is the npm package `steerloom`: the built local server and
browser UI with a `package.json`, no dependencies and no install scripts. It
runs on macOS, Linux or Windows with Node.js 22+. `scripts/release-assets.mts`
makes it (`steerloom.tgz`) from `steerloom-local.tar.gz`, the same files as an
archive. A copy that still runs a version from before the npm package fetches
that archive to update itself; from then on it has no such code, and updates
only by the npm command its notice shows.

It is built by `npm run package:local` (also part of `npm run build:hosted`)
from an explicit allowlist; local environment files, saved accounts, and
credentials are excluded. The build also fails on terms listed in
`STEERLOOM_PACKAGE_DENYLIST`; see
[launch setup](launch.md#4-create-the-render-service).

The package includes [local setup instructions](../LOCAL-SETUP.md) and
[facts for a software request](software-request.md). People install it with
npm and start it with one command (see the table above), which opens
`http://127.0.0.1:5173/`; nothing is built on their machine. Local accounts
and credentials stay separate from hosted accounts. Steerloom AI stays off
until the person saves an AI key; their questions then go to the service or the
address they chose, and to no other.

## Design preview

To review the hosted/local choice and local product page without Google
sign-in, run `npm run dev` and open
[the local design preview](http://127.0.0.1:5173/?preview=design). The local
product page also has a direct preview URL at `/?preview=design&view=local`;
preview navigation updates browser history so the selected page survives
refresh and supports the browser Back button.

It reuses the real page components with fictional data and makes no account or
workspace API requests. The hosted button shows an explanatory placeholder;
local setup, report previews, platform switching, and animations are
interactive. This route is development-only and is excluded from production
builds.

## Steerloom identity

The Steerloom mark is two stacks of tickets on a board. One ticket has moved
from the left stack to the top of the right stack, in the cyan → blue → violet
brand gradient, and a fading trail shows where it came from: work being steered
from one place to another. Resting tickets use the theme's primary text color,
and so does the name, set in Sora semibold with tight spacing. In the app the
mark is the `SteerloomMark` component (`src/components/SteerloomMark.tsx`),
which follows the light and dark theme and has a white version for filled
buttons; it also marks every "Ask Steerloom AI" entry point. Static files are in
`public/brands/steerloom-*.svg`; their use is described in
`public/brands/README.md`.

This is a visual rebrand. Existing `FLOWLENS_*` environment variables,
`.flowlens/` installation files, theme storage, API routes, and repository URL
remain compatible. No domain or trademark availability is implied.

## Review mode (development only)

`npm run dev`, then open `http://127.0.0.1:5173/?review` for an index of every
screen without signing in. `?review=new`, `?review=connected` and
`?review=briefings` run the real app against sample answers served in the
browser (`src/review/`): demo briefings, the ⋯ menu, AI key settings and the AI
chat (canned answer, no provider call). Real board loads are refused. The code
is behind `import.meta.env.DEV`, so production builds never contain it.

## Pages for machines

Readers that run no JavaScript, including the AI assistants people now ask
"is Steerloom worth using?", used to get an empty shell. They now get:
`public/about.html` (what Steerloom is, in plain words), `public/llms.txt`
(the same for language models, with the demo and policy links),
`public/robots.txt` (everything public may be read; `/api/` may not) and
`public/sitemap.xml`. `index.html` carries the headline, the lead and those
links inside `#root` until the app mounts. The hosted server allows exactly
these files (`server/hosted/http-server.ts`). Keep the four in step with the
landing copy when it changes.
