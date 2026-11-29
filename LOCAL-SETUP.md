# Run Steerloom locally

This package runs the existing Steerloom local workspace on your computer. It
does not connect your local account to a hosted Steerloom account. Your Jira
token (Data Center personal access token or Jira Cloud API token) is encrypted
in `.flowlens/` beside the application. Jira responses
and imported board rows are used for reports and are not saved as workspace
records. Only use company data if your organization's policy permits this setup.

## Company computers: download, check, then run

On a computer your company manages, use this way instead of the one-command
install. The installer is a file you download, check and then run, rather
than a download that runs at once.

1. Open the latest release:
   <https://github.com/Marto-Aleks/steerloom/releases/latest>. Note its
   version (for example `v2026.11.29.3`). The table at the end of the release
   notes lists the SHA-256 of every file in it.
2. Download the installer from that release in your browser (it uses your
   company's proxy): `install.sh` for macOS and Linux, `install.ps1` for
   Windows.
3. Check it before running it. Its SHA-256 must match the release page
   exactly.

   macOS and Linux, in Terminal:

   ```sh
   cd ~/Downloads
   shasum -a 256 install.sh
   ```

   Windows, in PowerShell:

   ```powershell
   cd $HOME\Downloads
   Get-FileHash .\install.ps1
   ```

4. Read it if you like: it is plain text. It installs only that release's
   package, and checks that package's SHA-256 before unpacking it.
5. Run it.

   macOS and Linux:

   ```sh
   sh install.sh
   ```

   Windows (some companies block running downloaded scripts; ask IT, or use
   [Step by step](#step-by-step-if-you-prefer) below):

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\install.ps1
   ```

To be told before anything runs, ask IT to try it on a managed computer
first: install, open Steerloom, stop it, and check what their tools report.

## macOS and Linux: one command

Copy the command from <https://steerloom.app/?hosted=1&page=local> (no account
needed) and paste it into Terminal. It is the same for everyone and never
expires:

```sh
curl -fsSL "https://github.com/Marto-Aleks/steerloom/releases/latest/download/install.sh" | sh
```

The command on the Steerloom page also reads your Mac's proxy setting, because
Terminal does not follow it on its own; on computers without a proxy it adds
nothing. It downloads from Steerloom's GitHub releases, which company
networks reach more often than steerloom.app, and checks the package against
the SHA-256 of that release before unpacking it. It installs into
`~/steerloom` (set `STEERLOOM_DIR` to choose another folder), adds Node.js 22
just for Steerloom when yours is missing or older (downloaded from nodejs.org
and checked against its published checksum), unpacks the ready-to-run app and
opens it in its own window. Nothing is installed from npm. No admin rights are
needed, and you can close Terminal afterwards.

Opening Steerloom from its app icon signs you in: the first start creates your
workspace on this computer, with no username or password to choose. The icon
writes a one-time code into a small sign-in page in Steerloom's data folder,
which only your computer account can read, and opens that page; the code never
appears in a web address or a command line, and it expires after two minutes.
Other programs and other people on the computer still see a sign-in page. On a
computer shared under one login, create separate accounts from the sign-in
page instead.

Next time, open **Steerloom** from Launchpad or Spotlight on macOS (it is in
`~/Applications`), or from your applications menu on Linux. It runs quietly in
the background; stop it with `~/steerloom/stop-steerloom`. Running the command
again updates Steerloom and keeps your local data.

## Windows: one command

Open Start, type PowerShell and press Enter, then paste this and press Enter
(it is also on <https://steerloom.app/?hosted=1&page=local>, under
**Windows 10 / 11**):

```powershell
irm "https://github.com/Marto-Aleks/steerloom/releases/latest/download/install.ps1" | iex
```

It works in Windows PowerShell 5.1 (built into Windows 10 and 11) and
PowerShell 7, needs no admin rights, and checks the package against the
release's SHA-256 before unpacking it. It
installs into `%USERPROFILE%\steerloom` (set `$env:STEERLOOM_DIR` to choose
another folder), adds Node.js 22 just for Steerloom when yours is missing or
older (checksum-verified), unpacks the app with Windows' built-in `tar`, adds
**Steerloom** to the Start menu and the desktop, and opens it in a Microsoft
Edge app window. Next time, open it from the Start menu or the desktop. Stop it
with `%USERPROFILE%\steerloom\stop-steerloom.cmd`. Running the command again
updates Steerloom and keeps your local data.

On managed computers, a company proxy, antivirus or download policy can block
nodejs.org or github.com (and `objects.githubusercontent.com`, where GitHub
keeps release files). If the command stops with an error, ask IT to allow
those sites or use the steps below.

**Updates.** When a new version is out, Steerloom shows **Update available**.
**Update now** downloads the new version from Steerloom's GitHub releases,
checks it against the size and SHA-256 the release's `latest.json` gives for
it, copies your data aside, and
restarts Steerloom with it; the page reconnects by itself. It runs no shell
and no installer: Steerloom's own Node.js downloads the file and its small
supervisor process (the `server.mjs` the launcher starts) puts the new files
in place, keeping `.flowlens/` and `.env.local`. If the new version does not
start, the previous one is put back and started, and the app offers the
update command instead. The previous version waits in `updates/previous`
beside the app until the next update.

Copies installed before version 2026.11.28.2 update once with the command
(paste it into Terminal or PowerShell): their **Update now** still starts the
installer through a shell, which security tools on company computers can
flag. To keep updates to the command only, add `STEERLOOM_SELF_UPDATE=off` to
`.env.local` in the `steerloom-local` folder.

## Step by step (if you prefer)

The download is the ready-to-run app: a small server (`server.mjs`) and the
built web app. It needs Node.js 22 or newer and nothing else. Install Node.js
for your operating system, save `steerloom-local.tar.gz` to Downloads, and open
Terminal (macOS) or PowerShell (Windows) in that folder.

On macOS:

```sh
tar -xzf steerloom-local.tar.gz
cd steerloom-local
node server.mjs --open
```

On Windows PowerShell:

```powershell
tar -xzf .\steerloom-local.tar.gz
cd .\steerloom-local
node server.mjs --open
```

Then open `http://127.0.0.1:5173/` and create your local account. Choose
**Connect Jira** and paste a Jira project link. For Jira Data Center, enter your
personal access token. For Jira Cloud (`*.atlassian.net`), enter your Atlassian
account email and an API token created at
[id.atlassian.com → Security → API tokens](https://id.atlassian.com/manage-profile/security/api-tokens).
Steerloom only reads from Jira. You can also connect Trello or try the fictional
demo without connecting Jira.

Some companies put Jira Data Center behind an API gateway that needs its own
key, separate from your personal access token: the token says who you are, the
key lets the request through the gateway. Ask the team that runs Jira access at
your company for it. If the gateway turns Steerloom away, Steerloom says so and
opens the **API gateway key** field for you.

Steerloom uses your computer's own proxy settings (macOS network settings or
Windows Internet Settings) when `HTTPS_PROXY` is not set, so it reaches sites
outside your company network the same way your browser does. Company Jira only
needs the VPN or office network. Automatic proxy files (PAC) are not followed:
if your company uses only a PAC file, set `HTTPS_PROXY` in `.env.local`.

If you started it by hand, keep that window open while you use Steerloom; on
later visits run `node server.mjs --open` from this folder again and stop it with
Ctrl+C. Port 5173 is used by default; set `STEERLOOM_PORT` in `.env.local` to
change it (Google and Atlassian sign-in expect 5173).

## What to keep private

- `.flowlens/` holds your accounts, dashboards and saved connections. Their
  tokens are encrypted with `.flowlens/credentials.key`, which sits beside
  them: anyone with the whole folder can decrypt them.
- `.env.local` holds your settings, and can hold keys in plain text.
- `backups/` (beside the app) holds copies of `.flowlens/` made before each
  update, without the encryption key and without `.env.local`, so a backup
  alone reveals no token. It still holds your account and dashboard data.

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
- **Steerloom AI, only if you set it up:** each question goes to the AI service
  you configured, with a summary of the report (numbers and item keys). If you
  allow it to read the board, the summaries, descriptions and comments of the
  items it reads go there too. That permission is remembered in this browser
  for every board; the chat panel says when it is on and lets you turn it off.
  Leave AI unconfigured, or use your organization's approved AI endpoint, if
  your work content must not reach another service.

## For IT: approving one release

To roll Steerloom out on managed computers, approve and distribute one exact
release rather than the latest:

1. Pick a release on <https://github.com/Marto-Aleks/steerloom/releases> and
   download its `steerloom-local.tar.gz`, `install.sh` and `install.ps1`.
2. Check each file's SHA-256 against the table on the release page.
3. Check that GitHub's build made them, from this repository's release
   workflow, with the [GitHub CLI](https://cli.github.com/):

   ```sh
   gh attestation verify install.sh --repo Marto-Aleks/steerloom
   gh attestation verify steerloom-local.tar.gz --repo Marto-Aleks/steerloom
   ```

4. Distribute those files yourselves. Each installer installs only the
   package of its own release and checks its SHA-256 first.

Releases from 2026.11.29.4 on carry this build record. To turn off in-app
updates, so that people stay on the approved release, set
`STEERLOOM_SELF_UPDATE=off` in `.env.local`.
