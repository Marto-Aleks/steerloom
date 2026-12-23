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
browser, signed in. npm installs one ready-built package: it has no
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

| Command               | What it does                                            |
| --------------------- | ------------------------------------------------------- |
| `steerloom`           | Starts Steerloom in the background and opens it         |
| `steerloom stop`      | Stops it                                                |
| `steerloom status`    | Says whether it runs, its version and where its data is |
| `steerloom uninstall` | Stops it and removes what earlier installs left         |
| `steerloom help`      | Lists the commands                                      |

You can close the command window after `steerloom`; it keeps running until
`steerloom stop` or until you sign out of the computer. `steerloom start
--no-open` starts it without opening the browser.

**No sign-in.** `steerloom` opens the app ready to use: the first start
creates your workspace on this computer, with no username or password to
choose. It writes a one-time code into a small start page in Steerloom's data
folder, which only your computer account can read, and opens that page; the
code never appears in a web address or a command line, and it expires after
two minutes. That opens an automatic session in your browser. It lasts while
you use Steerloom and ends after 30 days without use. When no session is open,
for example in another browser, Steerloom says to run `steerloom` again; it
never shows you a sign-in form. Other programs and other people on the
computer see that same page, and cannot open your workspace from it.

On a computer shared under one login, each person can create an account with
a username and password at `http://127.0.0.1:5173/?page=signup`. Those
accounts sign in on a sign-in page, and their sessions last eight hours.

**Updating.** When a new version is out, Steerloom shows **Update available**
with what is new and this command:

```sh
steerloom stop; npm install -g --ignore-scripts steerloom@latest; steerloom
```

Nothing runs while it installs (`--ignore-scripts`), and nothing updates by
itself. Steerloom checks a small version file on GitHub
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
- **Settings:** copy `.env.example` from the package to `~/.steerloom/.env.local`
  and fill in what you need. Port 5173 is used by default; set
  `STEERLOOM_PORT` to change it (Google and Atlassian sign-in expect 5173).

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
Windows Internet Settings) when `HTTPS_PROXY` is not set, so it reaches sites
outside your company network the same way your browser does. Company Jira only
needs the VPN or office network. Automatic proxy files (PAC) are not followed:
if your company uses only a PAC file, set `HTTPS_PROXY` in `.env.local`. npm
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
  reading, and keeps what it reads on this computer, in memory.
- **Update checks:** a plain request for the latest release on GitHub, with
  nothing about you, your boards or this computer.
- **Copy for Teams:** puts a short brief on your clipboard and sends nothing.
  It goes only where you paste it.
- **Steerloom AI, only if you set it up:** each question goes to the AI service
  you configured, with a summary of the report (numbers and item keys; with
  GitHub connected, also pull request references, sizes and timings). If you
  allow it to read the board, the summaries, descriptions and comments of the
  items it reads go there too. That permission is remembered in this browser
  for every board; the chat panel says when it is on and lets you turn it off.
  Leave AI unconfigured, or use your organization's approved AI endpoint, if
  your work content must not reach another service.

## For IT: approving one release

To roll Steerloom out on managed computers, approve and distribute one exact
release rather than the latest:

1. Pick a release on <https://github.com/Marto-Aleks/steerloom/releases> and
   download its `steerloom.tgz`. It is the npm package: the built app and a
   `package.json`, with no dependencies and no install scripts.
2. Check its SHA-256 against the table on the release page.
3. Check that GitHub's build made it, from this repository's release
   workflow, with the [GitHub CLI](https://cli.github.com/):

   ```sh
   gh attestation verify steerloom.tgz --repo Marto-Aleks/steerloom
   ```

   The copy on the npm registry carries npm's own provenance record
   (`npm audit signatures`).

4. Distribute that file yourselves, or mirror it in your own registry. It
   installs with `npm install -g ./steerloom.tgz` and the Node.js you provide.

What it does on the computer:

- **Files:** the package in npm's global folder, and `~/.steerloom` for data.
  No icon, no service, nothing that starts by itself at sign-in.
- **Processes:** `node` (a small supervisor) and `node` (the server), started
  by the person with `steerloom`. It starts no command shell or script host.
  It listens on `127.0.0.1` only. At start it reads the computer's proxy
  settings (`scutil --proxy` on macOS, `reg query` on Windows) and asks the
  browser to open.
- **Network:** the board systems the person connects, GitHub for the update
  check (a plain request for `latest.json`), and the AI endpoint if one is
  configured.
- **Updates:** never by itself. The person runs the npm update command, or
  you distribute the next approved file.
