# Run Steerloom locally

Steerloom runs on your own computer, reads your boards read-only and keeps
what it reads there. It does not connect your local account to a hosted
Steerloom account. Only use company data if your organization's policy
permits this setup.

## Install

Steerloom is the npm package `steerloom`. It needs
[Node.js 22 or newer](https://nodejs.org/en/download); on a company computer,
request Node.js from your company's software catalogue. Then, in Terminal
(macOS, Linux) or PowerShell (Windows):

```sh
npm install -g steerloom
steerloom
```

The first line installs it; the second starts it and opens it in your
browser, ready to use. npm installs one ready-built package: it has no
dependencies and runs no install scripts, and nothing is downloaded and run
as a script.

If `npm install -g` says it may not write to its folder (EACCES), your
Node.js keeps global packages where only an administrator may write. Use
`npx steerloom` instead, which needs no global install, or ask IT.

### Install from a file

Without the npm registry, or to install one exact, checked release:

1. Open the release on <https://github.com/Marto-Aleks/steerloom/releases>
   and download `steerloom.tgz`.
2. Check its SHA-256 against the table on the release page
   (`shasum -a 256 steerloom.tgz`, or `Get-FileHash .\steerloom.tgz` in
   PowerShell).
3. Install it: `npm install -g ./steerloom.tgz`

## Use

| Command                | What it does                                                                |
| ---------------------- | --------------------------------------------------------------------------- |
| `steerloom`            | Starts Steerloom in the background and opens it                             |
| `steerloom stop`       | Stops it                                                                    |
| `steerloom status`     | Says whether it runs, its version and where its data is                     |
| `steerloom boards`     | Lists your saved dashboards                                                 |
| `steerloom brief NAME` | Prints a dashboard's briefing, ready to paste; `--week` for a weekly status |
| `steerloom uninstall`  | Stops it and removes what earlier installs left                             |
| `steerloom help`       | Lists the commands                                                          |

You can close the command window after `steerloom`; it keeps running until
`steerloom stop` or until you sign out of the computer. `steerloom start
--no-open` starts it without opening the browser.

**No sign-in.** `steerloom` opens the app ready to use: the first start
creates your workspace on this computer, with no username or password to
choose. It writes a one-time code into a small start page in Steerloom's data
folder, which only your computer account can read, and opens that page; the
code never appears in a web address or a command line, and it expires after
two minutes. That opens an automatic session in your browser. It lasts until
Steerloom stops, or 30 days without use, and the next `steerloom` opens a new
one. When no session is open, for example in another browser, Steerloom says
to run `steerloom` again; it never shows you a sign-in form. Other programs
and other people on the computer see that same page, and cannot open your
workspace from it. Still, do not use Steerloom on a computer where people you
do not trust are signed in at the same time
([why](https://github.com/Marto-Aleks/steerloom/blob/main/docs/software-request.md)).

On a computer shared under one login, each person can have an account of
their own: run `steerloom`, then open `http://127.0.0.1:5173/?page=signup` in
the same browser and choose a username and password. Without an open workspace
no account can be created. Those accounts sign in on a sign-in page, and their
sessions last eight hours, or until Steerloom stops.

**A briefing in the command window.** While Steerloom is running,
`steerloom brief "Checkout"` prints the briefing of the dashboard with that
name: the same text as **Copy briefing**, with no item titles and no people's
names. Part of the name is enough, and with one dashboard you can leave it out.
Add `--sprint` for the running sprint, or `--week` for a weekly status to send
to stakeholders. It needs no AI key, and asks only your board, and GitHub if you
connected it. An open briefing has its command ready
to copy in the ⋯ menu.

**Updating.** When a new version is out, Steerloom shows **Update available**
with what is new and this command:

```sh
steerloom stop; npm install -g --ignore-scripts steerloom@latest; steerloom
```

Nothing runs while it installs (`--ignore-scripts`), and nothing updates by
itself. If the earlier version still runs, `steerloom` stops it and starts the
new one. Steerloom checks a small version file on GitHub
every hour, sending nothing; to turn that off, add
`STEERLOOM_UPDATE_CHECK=off` to `.env.local` in your data folder.

**Removing.** `steerloom uninstall` stops Steerloom and keeps your data;
`steerloom uninstall --data` removes your data too. Then
`npm uninstall -g steerloom` removes the program.

## Where things are

- **The program:** npm's global folder (`npm root -g`), replaced on update.
- **Your data and settings:** `~/.steerloom` (on Windows,
  `%USERPROFILE%\.steerloom`): `.flowlens/` with your accounts, dashboards and
  encrypted connections, `.env.local` with your settings, and `steerloom.log`.
  Set `STEERLOOM_HOME` to use another folder.
- **The log:** `steerloom.log` says what Steerloom did and when, in times and
  counts: each start, each board read, each AI answer, and the kind of any
  error. It never holds item keys, titles, names or the text of a question or
  an answer. Past 5 MB it is kept as `steerloom.log.1` and a new one begins.
- **Settings:** copy `.env.example` from the package to `~/.steerloom/.env.local`
  and fill in what you need. Port 5173 is used by default; set
  `STEERLOOM_PORT` to change it (Google and Atlassian sign-in expect 5173).
  A change works from the next start: `steerloom stop`, then `steerloom`.

## Coming from an earlier install

Copies set up before the npm package (a `steerloom` folder in your home
folder, with a Steerloom icon) move over on their own: install with npm and
run `steerloom`. The first start stops the earlier copy, copies its boards,
connections and settings to `~/.steerloom`, and removes its icon and start
files, so only one Steerloom can be started. The earlier folder is kept as a
copy; delete it when you are sure. If the earlier copy is too old to be asked
to stop, Steerloom says so: stop it with `~/steerloom/stop-steerloom`, then
run `steerloom` again.

## Connecting your boards

Choose **Connect Jira** and paste a Jira project link. For Jira Data Center,
enter your personal access token. For Jira Cloud (`*.atlassian.net`), enter
your Atlassian account email and an API token created at
[id.atlassian.com → Security → API tokens](https://id.atlassian.com/manage-profile/security/api-tokens).
Steerloom only reads from Jira. You can also connect Trello or Azure DevOps,
or try the fictional demo without connecting anything.

Some companies put Jira Data Center behind an API gateway that needs its own
key, separate from your personal access token: the token says who you are, the
key lets the request through the gateway. Ask the team that runs Jira access at
your company for it. If the gateway turns Steerloom away, Steerloom says so and
opens the **API gateway key** field for you.

Steerloom uses your computer's own proxy settings (macOS network settings or
Windows Internet Settings) when neither `HTTPS_PROXY` nor `HTTP_PROXY` is set,
so it reaches sites outside your company network the same way your browser
does. It reads them once at each start; `STEERLOOM_SYSTEM_PROXY=off` in
`.env.local` stops that. Company Jira only needs the VPN or office network.
Automatic proxy files (PAC) are not followed: if your company uses only a PAC
file, set `HTTPS_PROXY` in `.env.local`. npm
does not follow those settings: when `npm install -g steerloom` stops with
“ENOTFOUND” or another network error, [install from a file](#install-from-a-file)
instead, or ask IT for the company's npm registry or proxy.

## What to keep private

- `~/.steerloom/.flowlens/` holds your accounts, dashboards and saved
  connections. Their tokens are encrypted with `credentials.key`, which sits
  beside them: anyone with the whole folder can decrypt them.
- `~/.steerloom/.env.local` holds your settings, and can hold keys in plain
  text.

Keep these private and back them up according to your organization's rules.
Never upload them to a repository, a shared folder or a support ticket.

Steerloom sends tokens and keys only over HTTPS. It refuses a plain `http://`
address for Azure DevOps or a company AI endpoint (plain http is accepted only
for a model running on this computer), and never follows a redirect to
another site with a token.

## What leaves your computer

- **Your boards:** Steerloom reads Jira, Trello, Azure DevOps and GitHub, only
  reading, and keeps what it reads on this computer, in memory. With two or more
  dashboards it reads each saved board once when you open it (at most twelve);
  after that, only when you ask.
- **Update checks:** a plain request for the latest release on GitHub, with
  nothing about you, your boards or this computer.
- **Copy briefing** and **Weekly status** put a short message on your clipboard,
  and `steerloom brief` prints it in the command window. None of them sends it:
  it goes only where you paste it.
- **Steerloom AI, only if you set it up:** each question goes to the AI service
  you configured, with a reduced copy of the report: figures, the project
  key, item keys, and the names of the board, its stages, its item types and
  its sprints, with their goals and your team notes (with GitHub
  connected, also pull request references, sizes and timings), and the name of
  a person who holds at least 40% of the active items. When a question needs the
  board, the titles, descriptions, comments and other fields of the items it
  reads go there too, such as labels, priority, sprint and dates, with the
  history of their changes, the names of assignees, comment authors and whoever
  made a change, and the titles and states of parent, child and linked items,
  also from other projects. It does not ask first. The chat panel says so
  and lets you turn it off, for every board in this browser. Leave AI unconfigured,
  or use your organization's approved AI endpoint, if your work content must not
  reach another service.

Every host Steerloom can contact, and what turns each one off, is listed in
[facts for a software request](https://github.com/Marto-Aleks/steerloom/blob/main/docs/software-request.md#what-it-can-contact).

## For IT: approving one release

[Facts for a software request](https://github.com/Marto-Aleks/steerloom/blob/main/docs/software-request.md)
is the page for whoever approves software on company computers. It is also in
the package, as `SOFTWARE-REQUEST.md`. It covers:

- what the package installs and what runs, with the few programs it starts;
- every host it can contact and what turns each one off;
- what is stored where, and what the log holds;
- the policy file, with which an administrator limits the AI service, the
  boards and the code hosts to named hosts, or switches features off;
- how to check one exact release (SHA-256, GitHub's build attestation, npm's
  provenance record), and how to update and remove it.

To roll Steerloom out on managed computers, approve and distribute one exact
release rather than the latest: download `steerloom.tgz` from
<https://github.com/Marto-Aleks/steerloom/releases>, check it as that page
says, and install it with `npm install -g ./steerloom.tgz` and the Node.js you
provide.
