# Steerloom

![Steerloom: see where delivery really stands](public/social/steerloom-share-2.png)

**A delivery briefing for the person running the team:** which work needs a
decision, the board and code evidence behind it, and what to check next.

Steerloom reads your board's history from Jira, Trello or Azure DevOps
(Preview) and, optionally, your GitHub pull requests. It turns them into a
short briefing: what is late, where work piles up, when work is likely to be
done, and where the board and the code tell different stories. It only reads.
It never changes a board, a ticket or a repository.

## Try it

| Way                      | What you need                                          | Where                                                                                               |
| ------------------------ | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| **Demo**                 | Nothing. Fictional data, in the browser                | <https://steerloom.app/?demo=1>                                                                     |
| **On your own computer** | Node.js and two commands, no account                   | <https://steerloom.app/?hosted=1&page=local> or [the commands below](#install-on-your-own-computer) |
| **Hosted**               | A free account; the page says when accounts are paused | <https://steerloom.app/?hosted=1&page=signup>                                                       |
| **From source**          | Node.js 20.19 or newer                                 | [Run from source](#run-from-source), below                                                          |

### Install on your own computer

You need [Node.js 22 or newer](https://nodejs.org/en/download). On a Mac or
Linux, in Terminal:

```sh
npm install -g --prefix ~/.local steerloom
~/.local/bin/steerloom
```

On Windows, in PowerShell:

```powershell
npm.cmd install -g steerloom
steerloom.cmd
```

npm installs one ready-built package, with no dependencies and no install
scripts, into a folder of your own; the second line starts it and opens it in
your browser. While it runs, `steerloom brief` prints a briefing, or with
`--week` a weekly status, right in the command window. In this file `steerloom`
stands for the second line on your system. Each release also carries the
package as a file to check and install without the registry. Details, and why
the commands look like this: [LOCAL-SETUP.md](LOCAL-SETUP.md).

The version on your own computer is the one to use with a company board: the
board data and your tokens stay on that machine. If you connect an AI, it gets
your questions and the board data behind them. It is also where GitHub
connects. For whoever approves software at your company:
[facts for a software request](docs/software-request.md), with every host it
can contact and the policy file that limits it.

## What it shows

- **Which team needs you first, on your own computer.** Opening Steerloom reads
  your boards and shows one card each: what to raise, what changed since the
  last working day, and when the work is likely to be done: a date, or how much
  of the running sprint.
- **A weekly status in one click**, for one team or for all of them. What
  finished, what is late, how the date moved and what you need from the people
  you send it to. No AI key needed.
- **What needs a decision today.** Items past your team's own usual time,
  work piling up in one stage, and more started than finished, each with the
  items behind it.
- **Board and code, read together.** Per item: branch, pull request, review
  and merge next to the board stage, and a list of where the two disagree
  ("in progress" on the board, merged four days ago in the code).
- **When will it be done?** The date for any number of items, or how many are
  done by a day, from your team's own history: at 50% to 95%, and when the date
  moved, why.
- **Six flow numbers, each one explained.** Every number opens to show how it
  was calculated and which items set it. An arrow shows only when a change is
  more than the team's usual ups and downs.
- **Steerloom AI (optional).** Ask why something is stuck, what would win the
  days back, or whether the team got better since October. It answers from the
  briefing's evidence, forecasts and comparisons made in code, and bounded,
  read-only checks on your board. It needs an AI key of your own (Anthropic, OpenAI, Gemini,
  Grok, or a company endpoint); the briefing works without one.

Steerloom never scores individuals. Signals are about work and stages, not
about people.

## How it handles your data

- **Steerloom only reads.** It has no write operations on any provider, and
  where it can choose its rights, it asks for reading only. A Jira token has
  all the rights of the person it belongs to; Steerloom only reads with it.
- **Calculated in the browser**, and for `steerloom brief` by the Steerloom on
  your own computer. Board items, provider responses and chats are
  never written to disk or to a log, locally or on the hosted site. On your
  own computer the chat of the open dashboard is held in memory while
  Steerloom runs, for at most eight hours, so a reload does not lose it.
- **Tokens stay server-side.** Provider and AI credentials are encrypted
  (AES-256-GCM) and never returned to the browser. In the local version the
  "server" is your own computer.
- **No telemetry in the local version.** The hosted site keeps anonymous step
  counts, described in its [privacy notice](https://steerloom.app/privacy.html).
- **AI sees the minimum.** A reduced report, and only the items a question
  needs; you can turn that reading off. Never credentials, emails, attachments
  or worklogs.

Details: [Using Steerloom](docs/using-steerloom.md) and
[Providers, proxies and AI](docs/providers.md). Use Steerloom only with
projects and data you are allowed to access.

## Metrics at a glance

| Metric                 | Meaning                                                                        |
| ---------------------- | ------------------------------------------------------------------------------ |
| Cycle time             | Calendar time accumulated across visits to the stages you measure.             |
| Completed observations | Items whose latest qualifying exit is in the period; current work is excluded. |
| Median                 | Middle completed cycle time.                                                   |
| P85 ("usual")          | Time within which about 85% of items finished.                                 |
| Throughput             | Qualifying exits per week in the period.                                       |
| Late work              | Active items older than the P85 of finished ones.                              |

Period comparisons describe what happened; they do not prove a cause. Full
rules are in [metric definitions](docs/using-steerloom.md#metric-definitions).

## Run from source

Requires Node.js 20.19 or newer.

```bash
git clone https://github.com/Marto-Aleks/steerloom.git
cd steerloom
npm install
npm run dev
```

Open the address Vite prints, normally `http://127.0.0.1:5173/`. Create a
local account (password of at least 12 characters) and choose **Explore
demo**. No environment file is needed for the demo. Always use the same
hostname (`127.0.0.1` or `localhost`).

The development server only answers on your own machine; do not expose it.
Optional settings (proxy, AI endpoint, sign-in providers) go in `.env.local`:
copy `.env.example` and restart. Local data lives in `.flowlens/`, which Git
ignores.

To run the hosted version yourself (Supabase accounts, a Node server), see
[Hosted pilot](docs/hosted-pilot.md) and [Launch](docs/launch.md).

## Development

```bash
npm run dev           # local server on 127.0.0.1
npm run lint
npm run format:check
npm test
npm run build:hosted  # browser app, production server and the local package
```

Where things are:

| Folder      | What is in it                                                       |
| ----------- | ------------------------------------------------------------------- |
| `src/`      | The browser app (React, TypeScript): briefing, metrics, setup pages |
| `server/`   | Local and hosted servers: providers, AI, accounts, the npm package  |
| `supabase/` | Database migrations for the hosted version                          |
| `docs/`     | User and operator guides                                            |

Conventions and guardrails for changes are in [AGENTS.md](AGENTS.md). The
short version: provider access stays read-only, secrets stay server-side, no
real company data in tests, and nothing scores a person.

## Contributing

Steerloom is maintained by one person, in spare time. Issues are welcome,
especially "this did not work on my board" with the provider and what you saw.
For a larger change, open an issue first so we can agree on the approach. A
pull request should pass the four checks above.

Found a security problem? Please report it privately:
[SECURITY.md](SECURITY.md).

## Troubleshooting

| Problem                           | Check                                                                                                                                |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| "permission denied" (EACCES)      | npm's own folder belongs to the administrator: use the install command above, with `--prefix ~/.local`.                              |
| An older version starts           | An earlier copy comes first. Remove it: `npm uninstall -g steerloom`, with `sudo` before it if it was installed so.                  |
| "running scripts is disabled"     | Windows: type `npm.cmd` and `steerloom.cmd`, as above.                                                                               |
| Connection refused                | Installed: `steerloom status`, then `steerloom`. From source: run `npm run dev` and keep it open.                                    |
| "Run steerloom to open Steerloom" | Steerloom was stopped since, or this is another browser: run `steerloom` again.                                                      |
| "did not show that it is yours"   | An earlier version still runs: `steerloom` replaces it. If it is someone else's, set `STEERLOOM_PORT` in `.env.local`.               |
| Jira connection fails             | Check the Jira link, the token and the project.                                                                                      |
| Jira unreachable                  | Check VPN or network access to your Jira, and `HTTPS_PROXY`.                                                                         |
| Certificate error at work         | Use Node.js 22.19 or newer (24.5 in the 24 line), which reads the computer's own certificates.                                       |
| No boards                         | Confirm the project key and your Jira browse permission.                                                                             |
| No completed observations         | Measure stages before the last one, or choose a longer period.                                                                       |
| AI setup needed                   | Add an AI key on the workspace page.                                                                                                 |
| AI certificate error              | Set `FLOWLENS_AI_CA_FILE` to your organisation's CA file.                                                                            |
| "Managed by your organisation"    | A policy file limits this copy: the workspace page lists each rule. See [the policy file](docs/software-request.md#the-policy-file). |
| Session expired                   | Accounts with a password stay signed in for eight hours, or until Steerloom stops: sign in again.                                    |

More in [Providers, proxies and AI](docs/providers.md).

## Documentation

| Document                                       | For          | Covers                                                       |
| ---------------------------------------------- | ------------ | ------------------------------------------------------------ |
| [Using Steerloom](docs/using-steerloom.md)     | Users        | Briefings, reviews, late work, AI, metric definitions        |
| [Providers, proxies and AI](docs/providers.md) | Users, ops   | Jira, Trello, Azure DevOps, GitHub, proxies, AI endpoints    |
| [Local setup](LOCAL-SETUP.md)                  | Users        | Installing and running the local version                     |
| [Software request](docs/software-request.md)   | IT, security | What it installs, runs, contacts and stores; the policy file |
| [Authentication](docs/authentication.md)       | Users, ops   | Local accounts, Google sign-in, sessions                     |
| [Product pages](docs/product-site.md)          | Contributors | Landing and setup pages, the local package, visual identity  |
| [Hosted pilot](docs/hosted-pilot.md)           | Operators    | Supabase project, migrations, roles                          |
| [Launch](docs/launch.md)                       | Operators    | Provider apps, the server, production addresses              |

## Licence

Steerloom's code is released under the [MIT licence](LICENSE): use it, change
it, ship it.

A few things in this repository are not covered by that licence:

- **The Steerloom name, logo, the Loomy character and the product film** in
  `public/video/`. Please give a fork its own name and mark.
- **Other companies' marks** in `public/brands/` (Jira, Trello, Azure DevOps,
  GitHub, Figma and the AI services). They belong to their owners; see
  [public/brands/README.md](public/brands/README.md).
- **Fonts.** Inter and Sora are bundled unmodified under the SIL Open Font
  License 1.1. Their licence texts ship with every build: `FONTS-LICENSE.txt`
  in the npm package and the download, and
  [steerloom.app/fonts-license.txt](https://steerloom.app/fonts-license.txt).
- **Bundled libraries.** The built app carries React, Recharts and the other
  libraries it uses, each under its own licence (MIT or ISC). Their licence
  texts ship with every build: `THIRD-PARTY-LICENSES.txt` in the npm package
  and the download, and
  [steerloom.app/third-party-licenses.txt](https://steerloom.app/third-party-licenses.txt).
  The build stops if a bundled library has a licence that is not on the
  reviewed list in `server/build/third-party-licenses.ts`.
