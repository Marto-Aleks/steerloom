# Steerloom on your own computer: facts for a software request

This page is for the person who approves software on company computers, and
for whoever files the request. It says what the npm package `steerloom`
installs, what it runs, every host it can contact and what turns each one
off, what it stores, and how an administrator can limit it with one file.

The copy of this page inside a package (`SOFTWARE-REQUEST.md`) describes that
package. Each statement about hosts, programs, stored fields and timers is
held by a test that reads the code the package is built from; see
[How these statements are kept true](#how-these-statements-are-kept-true).

## In short

| Question                 | Answer                                                                                                                                             |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| What it is               | A web app that Node.js serves from the person's own computer to their own browser. It reads their boards, read-only, and turns them into a report. |
| Source and licence       | Open source under the MIT licence: <https://github.com/Marto-Aleks/steerloom>                                                                      |
| Needs                    | Node.js 22 or newer (22.19 or newer to read the computer's certificates). No administrator rights.                                                 |
| Installs                 | One ready-built package. No dependencies, no install scripts, no service, no icon, no browser extension.                                           |
| Starts by itself         | Never. The person types `steerloom`. Nothing is registered to run at sign-in or on a schedule.                                                     |
| Listens on               | `127.0.0.1` only (port 5173 unless changed). Not reachable from another computer.                                                                  |
| Contacts                 | Only the hosts listed below, and the board systems and AI service the person names. Nothing goes to a server run by Steerloom's maker.             |
| Stores                   | Settings, saved connections (encrypted) and view settings. No items, titles, descriptions or comments from a board.                                |
| Updates                  | Never by itself. The person runs an npm command, or you distribute the next approved file.                                                         |
| Can be limited centrally | Yes: [the policy file](#the-policy-file).                                                                                                          |

## What is installed

On macOS and Linux, `npm install -g --prefix ~/.local steerloom` puts one
folder into the person's own `~/.local/lib/node_modules`. On Windows,
`npm.cmd install -g steerloom` puts it into npm's global folder
(`npm.cmd root -g`), which Node.js keeps in the person's profile. The package
has no install scripts; add `--ignore-scripts` to have npm refuse them
whatever a package says.

| In the package                                                                  | What it is                                                                                     |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `server.mjs`, `supervisor.mjs`, `app.mjs`                                       | The program: built JavaScript, with every library it uses bundled in.                          |
| `dist/`                                                                         | The pages, styles, fonts and scripts the browser loads from this computer.                     |
| `server/ai/skills/`                                                             | Text files with instructions for Steerloom AI.                                                 |
| `package.json`                                                                  | Name, version and the `steerloom` command. No dependencies, no scripts.                        |
| `LICENSE`, `THIRD-PARTY-LICENSES.txt`, `FONTS-LICENSE.txt`                      | Steerloom's licence and the licence texts of what is bundled.                                  |
| `README.md`, `LOCAL-SETUP.md`, `SOFTWARE-REQUEST.md`, `.env.example`, `VERSION` | The set-up guide (twice, under both names), this page, a sample settings file, the build time. |

npm itself adds the `steerloom` command: a link in `~/.local/bin` on macOS
and Linux, and three small launcher files on Windows (`steerloom`,
`steerloom.cmd`, `steerloom.ps1`). They come from npm, not from the package.
On Windows the person types `steerloom.cmd`: with the usual execution policy
PowerShell refuses `steerloom.ps1`, and the policy does not have to change.
Windows runs a `.cmd` file with `cmd.exe`; this one starts Node.js with
`server.mjs` and does nothing else.

Neither Steerloom nor this way of installing it needs administrator rights.
No setting, shell file or PATH is changed, so on macOS and Linux the command
is typed with its folder, `~/.local/bin/steerloom`, unless that folder is on
the PATH already. On this page `steerloom` stands for the command as it is
typed on the computer in question.

The first start creates one folder for data: `~/.steerloom` (on Windows
`%USERPROFILE%\.steerloom`), or the folder `STEERLOOM_HOME` names. See
[What is stored](#what-is-stored-and-where).

## What runs

`steerloom` starts two processes, both the Node.js already on the computer
running the package's own files: a small supervisor, and the server as its
child. They run until `steerloom stop`, or until the computer shuts down or
the person's session on it ends. Stopping one stops the other, and nothing
starts either again: after a restart Steerloom runs only when the person
types `steerloom`.

Steerloom starts these programs and no others, each directly, with fixed
arguments, never through a command shell. On macOS and Windows each is
started by its full path in the system's own folders (or the browser's own
install folder), so a file of the same name elsewhere is never the one that
runs; on Linux `xdg-open` is found by name:

| Program                                                                                    | When                                     | Why                                                                                    |
| ------------------------------------------------------------------------------------------ | ---------------------------------------- | -------------------------------------------------------------------------------------- |
| `node`                                                                                     | At `steerloom`                           | The two processes above.                                                               |
| `open` (macOS), `xdg-open` (Linux), `explorer.exe`, `msedge.exe` or `chrome.exe` (Windows) | At `steerloom`, unless `--no-open`       | Opens Steerloom's page in the person's browser.                                        |
| `scutil --proxy` (macOS), `reg query` (Windows)                                            | Once at start, only when no proxy is set | Reads the computer's proxy settings. [Can be switched off](#proxies-and-certificates). |

It never does any of the following:

- start a command shell or script host (`cmd`, PowerShell, `sh`, `osascript`,
  `wscript`), or `curl`, `tar` or an installer;
- run code that is not in the package: no downloaded code, no plug-ins, no
  code built from text while it runs;
- register a service, a scheduled task or a login item;
- listen on any address but `127.0.0.1`;
- download, unpack or replace its own program files.

One piece of the program is not JavaScript. The network library bundled in
`app.mjs` (undici, from the Node.js project) reads the answers of other
servers with a parser compiled to WebAssembly. The parser's bytes are part of
`app.mjs`; nothing is loaded from anywhere else, and no other WebAssembly is
used.

Every request to its port passes one check before anything else: it must
name this computer, and if a web page sends it, that page must be Steerloom's
own. A page from another site that tries to reach the port is refused. Another
program on the same computer can send a request that passes this check. It
gets nothing of the person's without the session or the access key described
next.

The app opens with an automatic session, so the person never types a
password. The code that opens it is in a file in the data folder. The session
has two halves: a cookie, which no script can read, and a page key, which the
browser keeps for Steerloom's own address, port included. A browser sends a
cookie for `127.0.0.1` to any program on the computer whose page it opens, so
the cookie alone opens nothing. Every session ends when Steerloom stops.

`steerloom boards` and `steerloom brief` print the person's saved dashboards,
and a briefing, a weekly status or a forecast, in the command window. They ask
the Steerloom that is running, at `127.0.0.1` and never through a proxy, and
start no other program. They show it an access key: a random value Steerloom
makes at every start, keeps in the data folder, and removes when it stops.
First that Steerloom proves that it holds the same key, by answering a random
question with it; a program that cannot is never shown the key. The key opens
the list of dashboards and, for each, its briefing, its weekly status and how
many items were finished on each day, which the forecast is made from. It opens
nothing else: no setting, no credential, no question to an AI service. A
program that already runs as that person could read the key, as it could read
the rest of the data folder.

After an update, the version that is typed is the one that runs: if another
one still runs, `steerloom` asks it to stop, with a one-time code that does
nothing else, and starts in its place.

Steerloom is meant for a computer one person uses at a time. `127.0.0.1` is
shared by everyone signed in to the same machine, so on a terminal server each
person needs a port of their own (`STEERLOOM_PORT` in the settings file). A
running copy opens nothing for the others there: not the person's workspace,
and no account in it.

One thing Steerloom cannot prevent. While it is stopped, someone else's
program can take its port. If the person's browser opens the address then, a
restored tab for example, that program's page can pass for Steerloom. It can
also leave something in the browser that goes on reading the workspace when
Steerloom runs again. So do not use Steerloom where the others signed in to
the machine are not trusted.

## What it can contact

Steerloom's server sends requests only for the reasons below. The page in
the browser may contact nothing but this computer (its content security
policy says `connect-src 'self'`).

| Host                                                                                                                       | When                                                                                                                                                                                | What turns it off                                                | Policy key                                      |
| -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------- |
| The Jira, Azure DevOps Server or GitHub Enterprise host the person names                                                   | When they open Steerloom (it reads the saved boards once, see below), connect, open or refresh a board, print its briefing, weekly status or forecast, or ask Steerloom AI about it | No such connection                                               | `boards.allowedHosts`, `codeHosts.allowedHosts` |
| `api.atlassian.com`, `auth.atlassian.com`                                                                                  | A Jira Cloud board connected through Atlassian's own sign-in                                                                                                                        | Not set up unless the settings file holds an Atlassian client id | `boards.allowedHosts`                           |
| `dev.azure.com`                                                                                                            | An Azure DevOps board the person connected                                                                                                                                          | No such connection                                               | `boards.allowedHosts`                           |
| `api.trello.com`, `trello.com`                                                                                             | A Trello board the person connected                                                                                                                                                 | No such connection                                               | `boards.allowedHosts`                           |
| `api.github.com`                                                                                                           | Pull requests of the repositories the person connected: when they open Steerloom, and with each briefing                                                                            | No GitHub connection                                             | `codeHosts.allowedHosts`                        |
| `api.anthropic.com`, `api.openai.com`, `generativelanguage.googleapis.com`, `api.x.ai`, or the AI address the person names | When the person saves an AI key, opens its form to change it, or asks Steerloom AI a question                                                                                       | No AI key saved                                                  | `ai.enabled`, `ai.allowedHosts`                 |
| `github.com`                                                                                                               | Once an hour, and when the page loads: asks whether a newer version exists                                                                                                          | `STEERLOOM_UPDATE_CHECK=off` in the settings file                | `updateCheck`                                   |
| `api.figma.com`                                                                                                            | Only for a Figma connection saved by an earlier version; this one has no place to add it                                                                                            | No such connection                                               | `figma.enabled`                                 |
| `accounts.google.com`, `oauth2.googleapis.com`, `www.googleapis.com`                                                       | Sign-in with Google. Nobody needs it on their own computer                                                                                                                          | Off unless the settings file holds a Google client id            | `googleSignIn.enabled`                          |

Notes for a firewall rule:

- **The saved boards are read when Steerloom opens.** With two or more saved
  dashboards, opening Steerloom's page reads each saved board once, one after
  the other, at most twelve, and GitHub once if it is connected. The board
  system sees many read requests from the person's token within a few minutes:
  about 20 for a Jira Data Center board of 500 items, about 75 for one of
  2,000. A board read less than ten minutes before is not asked for again. A
  refused sign-in stops the reading for that connection; a "too many requests"
  answer or no network stops it for every connection to that host. Every later
  read needs a click or a typed command. Loading the page anew counts as
  opening Steerloom, also when the browser does that by itself for a tab it
  had put to sleep. To keep a board from being read, remove its dashboard, or
  leave its host out of `boards.allowedHosts`.
- **The update check** asks
  `https://github.com/Marto-Aleks/steerloom/releases/latest/download/latest.json`.
  GitHub answers by passing the request on to its own file host, a name under
  `githubusercontent.com`. The request carries no account, no identifier and
  no version number. The answer is a version number and a few lines of notes;
  no program file is fetched. If the request is blocked, nothing fails and no
  notice is shown.
- **Requests that carry a token or a key** go over HTTPS, and never follow a
  redirect to another host. A plain `http://` address is accepted only for
  this computer itself.
- **Links** in the app (where to get an AI key or a Jira token, the releases
  page) open in the browser only when the person clicks them. Steerloom itself
  sends nothing there.
- **Nothing else is contacted.** There is no usage tracking, no crash
  reporting and no account at Steerloom.

### What reaches an AI service

Nothing, until the person presses **Check and save** on an AI key. That sends
the key, with a one-line check question, to the service or the address named
beside the button; a key that is only typed goes nowhere. From then on, each
question they ask goes to the service they chose, with:

- the question, and the earlier turns of the same chat;
- a reduced copy of the report: figures, the project key, item keys, and the
  names of the board, its stages, its item types and its sprints, with their
  goals, and the notes the team wrote in Steerloom. When one person holds
  at least 40% of the active items, also that person's name. With GitHub
  connected, also pull request references, sizes and timings;
- when a question needs the board: the title, description, comments and other
  fields of the items Steerloom AI reads for it, such as labels, priority,
  sprint and dates; the history of their changes; the names of assignees,
  comment authors and whoever made a change; and the titles and states of
  parent, child and linked items, which can belong to other projects. It does
  not ask first. The chat panel says that it reads the
  board, and the person can turn it off there.

Credentials, emails, attachments and worklogs are never sent. To keep work
content inside the company, allow only the company's own AI address with
`ai.allowedHosts`, or switch Steerloom AI off with `ai.enabled`.

An AI service in OpenAI's style may be asked at two addresses of the same host,
`…/chat/completions` and the newer `…/responses`; no other host is involved.
At the newer one a service stores answers unless a request says otherwise.
Every request Steerloom sends there says so (`store: false`); it never asks
without that, not even a service that refuses it. Once a service says that it
stored an answer all the same, Steerloom sends nothing more to that address
until the key is saved again or Steerloom restarts. What a service logs besides,
to detect abuse or because your organisation switched logging on, follows its
terms and your settings there, not Steerloom.

### Proxies and certificates

- A proxy named by `HTTPS_PROXY` (in the environment or the settings file) is
  used. With none named, Steerloom reads the computer's own fixed proxy and
  its exceptions once at start. `STEERLOOM_SYSTEM_PROXY=off`, or
  `systemProxyLookup` in the policy file, stops that lookup: then no program
  is started for it.
- Addresses in those exceptions, or in `NO_PROXY`, are reached directly: board
  systems, Atlassian's sign-in, GitHub and the AI service. A proxy named for
  Trello or for Atlassian's sign-in alone is used whatever the exceptions say.
  This computer itself, such as an AI model on `localhost`, is never reached
  through a proxy.
  The policy file holds either way: it is asked before any connection is made.
- Automatic proxy files (PAC) are not followed, because following one means
  running a script from the network. A proxy that asks for a sign-in of its
  own is not supported: Steerloom then says so, and names the address that
  needs an exception.
- On Node.js 22.19 or newer (24.5 or newer in the 24 line), Steerloom trusts
  the certificates the computer trusts, so a network that inspects HTTPS
  works. It reads the certificate store and never changes it. Certificate
  checking cannot be switched off.

## What is stored, and where

Everything is in the data folder, `~/.steerloom`. On macOS and Linux the
folder and the files below are readable by the person's own account only. On
Windows they take the access rules of the profile folder they are in.

| File                                            | Holds                                                                                                                                                                                                                                          |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.flowlens/workspace.json`                      | The account's name; each saved connection's name and kind; each saved dashboard's name, board id and view settings; the notes the team wrote in Steerloom; which AI service and model. Tokens and keys are inside it, encrypted (AES-256-GCM). |
| `.flowlens/credentials.key`                     | The key that encrypts them. Anyone who has this whole folder can decrypt them, so the folder is to be kept as private as the tokens.                                                                                                           |
| `.flowlens/sessions.json`                       | For each open session: a fingerprint of it, whose it is and when it ends. Not the session itself. Emptied at every start.                                                                                                                      |
| `.flowlens/start.key`, `start.html`, `stop.key` | One-time codes that open the automatic session and let `steerloom stop` stop it. A code works once, for two minutes.                                                                                                                           |
| `.flowlens/access.key`                          | The access key described above and the port it is for, while Steerloom runs. New at every start, removed at stop. After a crash the file can stay behind; its key opens nothing by then.                                                       |
| `.env.local`                                    | Settings, if the person writes any. It can hold keys in plain text; saving them in the app instead keeps them encrypted.                                                                                                                       |
| `steerloom.log`, `steerloom.log.1`              | The log, described below.                                                                                                                                                                                                                      |
| `steerloom-message.html`                        | Only when Steerloom cannot start because its port is taken: a page that says so.                                                                                                                                                               |

**No board content is written to disk.** Items, titles, descriptions,
comments and people's names are read into memory when Steerloom reads a board:
when it opens, and when a board is opened, refreshed or printed. The server
drops its copy after ten minutes. The page holds the open briefing, and for
each saved dashboard its figures and its weekly status (item keys and up to four
item titles), until it is closed, reloaded or signed out. `steerloom brief` prints to the
command window only: the names of the board, its stages and its sprints, item
keys with their links, and figures, with no item title and no person's name.

The chat with Steerloom AI is held in memory too, so that a reload does not
lose it: one chat per session, for the dashboard that is open. It is forgotten
eight hours after its first question, when the person opens another dashboard,
clears the chat or signs out, and when Steerloom stops. It is never written to
a file, to the log or to the browser's storage.

The browser keeps one cookie, the session, which scripts and other sites
cannot read, and a few small notes for the page, none with board content: the
page key, which opens nothing without the cookie; which dashboard a tab has
open, so that a reload returns to it; that Steerloom AI is not to read the board, if the person turned that
off; which version's update notice to show later; and that an opening animation already played.

### The log

Every line starts with the time (UTC). The log holds:

- start and stop, the address Steerloom runs at, and the policy file in
  force with each of its rules;
- the proxy address read from the computer's settings, if one is used;
- one line per board read: the kind of board, how many items and changes,
  and the seconds it took;
- one line per answer from Steerloom AI: the outcome, the model's name, the
  seconds it took, and counts of requests, lookups and tokens;
- one line per pull-request read: counts and seconds;
- one line per briefing, weekly status or forecast printed with
  `steerloom brief`: the number of items and the seconds it took;
- for an error: its kind and the place in Steerloom's code, never its text.

It never holds an item key, a title, a person's name, a credential, the
address of a board, or the text of a question or an answer. When Steerloom
starts and the log has passed 5 MB, it is renamed to `steerloom.log.1`,
replacing the one before, and a new log begins.

## The policy file

One file, placed by an administrator, limits what Steerloom may contact and
switches features off:

| System  | Place                                                |
| ------- | ---------------------------------------------------- |
| Windows | `%ProgramData%\Steerloom\policy.json`                |
| macOS   | `/Library/Application Support/Steerloom/policy.json` |
| Linux   | `/etc/steerloom/policy.json`                         |

```json
{
  "ai": { "enabled": true, "allowedHosts": ["ai.example.com"] },
  "boards": { "allowedHosts": ["jira.example.com"] },
  "codeHosts": { "allowedHosts": [] },
  "figma": { "enabled": false },
  "googleSignIn": { "enabled": false },
  "updateCheck": false
}
```

| Key                                                              | Value         | Effect                                                                                                                              |
| ---------------------------------------------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `ai.enabled`                                                     | true or false | False: Steerloom AI is off. No request to any AI service, and the app says the organisation switched it off.                        |
| `ai.allowedHosts`                                                | list of hosts | Steerloom AI may contact only these.                                                                                                |
| `boards.allowedHosts`                                            | list of hosts | Boards may be read only from these. Jira Cloud through Atlassian's sign-in needs `api.atlassian.com` and `auth.atlassian.com`.      |
| `codeHosts.allowedHosts`                                         | list of hosts | Pull requests may be read only from these.                                                                                          |
| `figma.enabled`                                                  | true or false | False: no request to Figma.                                                                                                         |
| `googleSignIn.enabled`                                           | true or false | False: no sign-in with Google.                                                                                                      |
| `updateCheck`                                                    | true or false | False: no check for a newer version, and no update notice.                                                                          |
| `systemProxyLookup`                                              | true or false | False: the computer's proxy settings are not read, and no program is started for it.                                                |
| `assistantConnection.enabled`, `assistantConnection.allowTitles` | true or false | Reserved for a connection to other assistants, which this version does not have. They are read and checked, and change nothing yet. |

How it behaves:

- **It can only restrict.** A key left out changes nothing. With no file,
  Steerloom behaves as this page describes.
- **A host list** holds host names only: `jira.example.com`, or
  `*.example.com` for every name under `example.com`. No scheme, port or
  path. An empty list allows none.
- **It is enforced where a request leaves**, not only in the forms: a request
  to a host that is not allowed is never sent, whatever was saved before the
  file was placed.
- **It is read from disk once, at start**, and never fetched from anywhere.
  A change takes effect at the next start.
- **A file that cannot be used closes rather than opens.** If it is not valid
  JSON, has a key Steerloom does not know, a value of the wrong kind, is
  larger than 64 KB or cannot be read, Steerloom AI and the update check stay
  off until it is corrected, and the workspace page says why. Boards stay
  reachable: such a file switches features off, it cannot name hosts.
- **On Windows** the file is also looked for in `C:\ProgramData\Steerloom`,
  whatever `%ProgramData%` says, so changing that variable hides nothing.
- **The person sees it.** The workspace page shows "Managed by your
  organisation" with each rule in force, and the log names the file and the
  same rules.

What it is not: a barrier against the owner of the computer account. The
file is read by a program that runs as that person, so it holds for anyone
who cannot change that program or its Node.js. Create the folder with write
access for administrators only, so the file cannot be replaced.

## Licences

- Steerloom: MIT (`LICENSE`).
- Bundled libraries: MIT and ISC today, with each notice and licence text in
  `THIRD-PARTY-LICENSES.txt`. The build accepts only licences that are met by
  shipping the notice and the text (0BSD, Apache-2.0, BSD-2-Clause,
  BSD-3-Clause, ISC, MIT) and stops on any other. The package has no other
  dependencies.
- Bundled fonts: Inter and Sora, under the SIL Open Font License 1.1, with
  the texts in `FONTS-LICENSE.txt`.

Node.js, the browser and npm are not part of the package and come with their
own licences.

## Check, update, remove

**Check one exact release.** Download `steerloom.tgz` from the release on
<https://github.com/Marto-Aleks/steerloom/releases>, compare its SHA-256 with
the table on the release page, and check that GitHub's release workflow
built it:

```sh
gh attestation verify steerloom.tgz --repo Marto-Aleks/steerloom
```

Install that file with
`npm install -g --prefix ~/.local --ignore-scripts ./steerloom.tgz`, on
Windows with `npm.cmd install -g --ignore-scripts ./steerloom.tgz`, or mirror
it in your own registry. Without `--prefix`, npm puts it into its global
folder; on macOS and Linux that can need an administrator. The copy on the npm
registry carries npm's provenance record (`npm audit signatures`).

**Update.** Never by itself. When a newer version exists the app shows the
command for that computer and the person runs it; with the update check off,
you decide when. On macOS and Linux:

```sh
~/.local/bin/steerloom stop; npm install -g --prefix ~/.local --ignore-scripts steerloom@latest; ~/.local/bin/steerloom
```

On Windows:

```powershell
steerloom.cmd stop; npm.cmd install -g --ignore-scripts steerloom@latest; steerloom.cmd
```

**Remove.** `steerloom uninstall --data` stops it and removes the data
folder. `npm uninstall -g --prefix ~/.local steerloom`, on Windows
`npm.cmd uninstall -g steerloom`, removes the program. What stays is not
Steerloom's to remove: the notes and the cookie the browser keeps for
`127.0.0.1` (they open nothing any more), npm's own download cache, and a
policy file if you placed one.

## How these statements are kept true

The package is built from the public source, and one test file reads that
source on every build:
[`server/local/safety-rules.test.ts`](https://github.com/Marto-Aleks/steerloom/blob/main/server/local/safety-rules.test.ts).
It fails the build when the code would:

1. start a program that is not on the list above, or ask for a shell;
2. run code that is not in the package;
3. name a scheduler or a service manager;
4. listen anywhere but `127.0.0.1`, let a route skip the entrance check, or
   let the access key or the session cookie alone open anything else;
5. name an outside host that is not on the reviewed list and on this page;
6. send anything on a timer other than the update check, or read a board
   because the page came back into view;
7. store a field that was not reviewed, write files or log lines from a part
   of the code that was not, or put a key or a code in a log line.

What was reviewed is written down beside it, in
[`server/local/reviewed.ts`](https://github.com/Marto-Aleks/steerloom/blob/main/server/local/reviewed.ts).
The release also installs the packed file on Windows, macOS and Linux, starts
it, tries what this page says about its port, its session, its commands and
its files, and stops it.

To report a security problem, see
[SECURITY.md](https://github.com/Marto-Aleks/steerloom/blob/main/SECURITY.md).
