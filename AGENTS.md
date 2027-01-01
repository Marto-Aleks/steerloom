# Steerloom repository instructions

## Product

- Steerloom is a delivery-flow workspace for team leads. Users connect Jira
  Cloud, Jira Data Center, Trello or Azure DevOps (Preview; and, on their own
  computer, GitHub pull requests), select boards, choose the stages to measure,
  and use saved dashboards with a read-only analysis agent.
- Two ways to run it, sharing the same browser app and analytics:
  - **Local**: the npm package `steerloom` (`server/local`: a Node server on
    loopback, built by `vite.local.config.ts`), and the Vite dev server for
    development. Both use `server/workspace`, `server/connections` and
    `server/ai`; accounts and encrypted credentials live in `.flowlens/`.
  - **Hosted**: production Node server (`server/hosted`) with Supabase
    accounts/workspaces, deployed on Render behind Cloudflare at
    `https://steerloom.app`.
- The platform is provider- and company-neutral. Every user connects their own
  boards from the UI; never add machine-wide credential discovery, internal
  company hosts, instances, project keys or tooling to code, docs or defaults.
  `scripts/package-local.mjs` fails the public local package on such references.
- Legacy `FLOWLENS_*` environment variables and `.flowlens/` paths are kept for
  compatibility; new settings use `STEERLOOM_*`.

## Guardrails

- Provider access is read-only. Never add Jira or Trello write operations or
  write scopes. Allowlist requested and returned fields.
- Tokens, API keys, OAuth secrets and session secrets stay server-side: never in
  browser code, URLs, logs, JSON responses or `VITE_`-prefixed variables. One
  exception, on a person's own computer: the page key
  (`server/workspace/page-key.ts`). A browser sends a session cookie to every
  program on `127.0.0.1`, so there the cookie alone must never open anything:
  Steerloom's page also shows this key, which it gets once, when a session
  opens, and keeps in its browser storage. The key opens nothing without the
  HttpOnly cookie, and nothing after a restart.
- All flow calculations run in the browser, with two exceptions, both in memory
  and for one answer. The own-computer server runs the same shared code
  (`src/lib/briefing`) to answer `steerloom brief` (`server/briefing`), and with
  `--items` or `--by` the command makes the forecast again from the day counts
  in that answer (`server/local/brief.ts`). For a question to Steerloom AI,
  either server makes a forecast again or compares two periods
  (`calculationTools` in `server/ai/agent-tools.ts`), from numbers the page sent
  with the question: how many items finished each day, and each item's finish
  day and days in work, without keys or titles. It also counts the stages and
  the last sprints of the report it was sent (`server/ai/counted.ts`), because
  models count them wrong.
- Never persist or log imported board rows, provider responses or chat
  conversations. In memory only, there are three exceptions: the server's copy
  of a board it read, for ten minutes (`server/connections/index.ts`); on a
  person's own computer, the open dashboard's chat while Steerloom runs
  (`server/ai/kept-chat.ts`: one per session, at most eight hours, never in a
  file, the log or browser storage); and, in the page, each card's figures and
  weekly status (up to four item titles), never its board. The hosted server
  keeps no chat.
- The own-computer server's access key (`server/local/access-key.ts`) opens the
  two routes in `server/briefing/route.ts` and nothing else. Never accept it on
  a route that changes something, returns a credential or asks an AI service,
  and never give it to the page. The commands ask the running copy through
  `server/local/own-copy.ts` only, and show it a key or a code only once it
  has proved that it uses this person's data folder.
- What the cards, the briefing, the weekly status and `steerloom brief` say
  comes from one place, `src/lib/briefing/message.ts`: no item titles, no
  people's names, and that holds for the message about all teams too. One
  exception: the weekly status of one team copied in the page names up
  to three finished items by title and gives the title of the item it asks
  about (`titles` in `src/lib/briefing/week-status.ts`); in Terminal it never
  does. Below the title, text typed on a board never starts a line of a
  message: a number or a fixed label does. The weekly status goes to people who
  do not know the board, so item titles and a sprint's name stand in quotation
  marks there that they cannot close, and never become a link
  (`quotedName` and `withoutLinks` in `src/lib/briefing/visible-text.ts`).
- The hosted server must keep membership checks on every workspace read,
  mutation, provider callback and token refresh. It runs as exactly one
  instance (disk-backed sessions).
- Do not add telemetry or analytics, a new data store, or new third-party
  services without explicit user approval.
- Never use real company data in tests, fixtures, examples or screenshots; use
  fictional values and `*.example.invalid` hosts.

### The package people install

`server/local/safety-rules.test.ts` reads the code the npm package is built
from and fails when it steps outside what `server/local/reviewed.ts` lists.
The package:

1. starts no program beyond the reviewed few, and never a shell;
2. runs only the code it ships: no `eval`, no downloaded code, no install
   scripts, no dependencies in the published manifest;
3. leaves nothing that runs later: no scheduler, service or login item;
4. listens on `127.0.0.1` only, behind the entrance check
   (`server/http/own-request.ts`);
5. sends every request to another computer through `outbound()` in
   `server/http/outbound.ts`, to hosts on the reviewed list or named by the
   person; the policy file (`server/local/policy.ts`) is enforced there. A
   proxy agent is made in `server/http/proxy-agent.ts` only, which asks a proxy
   that hangs up once instead of without an end;
6. sends only when the person acts; the one timer that sends is the update
   check. Opening Steerloom is such an act: it reads the saved boards once. The
   page coming back into view, into focus or online is not, and never starts a
   board read;
7. stores no board content: the stored fields, the files written and the
   files that write log lines are all listed.

A change that needs a new host, program, timer, stored field, file or log
line fails until it is reviewed and added to `reviewed.ts`; a new host also
goes on `docs/software-request.md`. A log line is one text of times, counts
and kinds: never pass an error or an object to `console`; use `errorSummary`
(`server/http/error-summary.ts`).

## Code conventions

- Use strict TypeScript and avoid `any`.
- Keep CSV, column-matching, statistics and provider normalisation outside React
  components, deterministic and covered by domain tests.
- Explain metrics with transparent rule-based text; never score individuals.
- Use accessible labels, keyboard-operable controls, visible focus states,
  semantic headings and sufficient contrast. Support 320 px widths upwards.
- Edit existing CSS rules instead of appending overrides; reuse tokens from
  `src/styles/tokens.css` and primitives from `src/components/ui`.
- Update `README.md` or `docs/` whenever user-visible behaviour or
  data-handling assumptions change.

## Before finishing a change

CI runs these on every push and pull request; run and fix them locally:

```bash
npm run lint
npm run format:check
npm test
npm run build:hosted
```

CI also audits the shipped dependencies (`npm audit --omit=dev`) and, on
Windows, macOS and Linux, installs the packed file, starts it and stops it
(`scripts/smoke-package.mjs`).

Add or update domain-level tests for statistics, provider normalisation and
server authorization changes. Avoid tests that only assert that a component
renders.
