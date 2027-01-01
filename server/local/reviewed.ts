/*
 * What has been looked at and accepted in the own-computer package. The guard
 * tests (safety-rules.test.ts) compare the shipped code with these lists and
 * fail on anything that is not here: a new program to start, a new address,
 * a new timer, a new file written, a new stored field.
 *
 * Adding a line here is a decision about what Steerloom does on someone's
 * computer, not a way to make a test pass. Each line says what the thing is
 * for. A new outside address also goes on the software-request page
 * (docs/software-request.md), which the tests check too.
 *
 * Nothing in the package imports this file.
 */

/** The only files that may start another program, and with what. */
export const PROGRAM_STARTERS: Record<string, { uses: string[]; why: string }> =
  {
    'server/local/open-window.ts': {
      uses: ['spawn'],
      why: 'Opens the browser window, by the browser’s own program file or the system’s opener.',
    },
    'server/local/supervisor.ts': {
      uses: ['spawn'],
      why: 'Starts the Steerloom server itself: the same Node.js and the same file.',
    },
    'server/local/system-proxy.ts': {
      uses: ['execFileSync'],
      why: 'Reads the computer’s proxy settings once at start (scutil on macOS, reg on Windows). Off with STEERLOOM_SYSTEM_PROXY=off or the policy file.',
    },
  }

/** Every program Steerloom can start, by file name. Node.js itself is the only other one. */
export const PROGRAMS = [
  'open',
  'xdg-open',
  'explorer.exe',
  'msedge.exe',
  'chrome.exe',
  'scutil',
  'reg.exe',
] as const

/** Never started, by any name: command shells and script hosts. */
export const SHELLS = [
  'sh',
  'bash',
  'zsh',
  'dash',
  'fish',
  'cmd',
  'command',
  'powershell',
  'pwsh',
  'osascript',
  'wscript',
  'cscript',
  'mshta',
  'rundll32',
  'regsvr32',
  'msiexec',
  'curl',
  'wget',
  'tar',
  'npm',
  'npx',
] as const

/** Names of the system's schedulers and start-at-login tools: never in shipped code. */
export const SCHEDULERS = [
  'schtasks',
  'launchctl',
  'crontab',
  'systemctl',
  'launchd',
  'LaunchAgents',
  'LaunchDaemons',
  'at.exe',
  'Task Scheduler',
  'CurrentVersion\\Run',
  'Startup',
  'autostart',
  'systemd',
] as const

/**
 * Modules the server code may import, and where. A module that is not here,
 * or a file that is not named for a restricted one, fails the tests.
 */
export const SERVER_MODULES: Record<string, 'any' | string[]> = {
  'node:crypto': 'any',
  'node:fs': 'any',
  'node:fs/promises': 'any',
  'node:os': 'any',
  'node:path': 'any',
  'node:url': 'any',
  'node:util': 'any',
  'node:zlib': 'any',
  // Starting a program: see PROGRAM_STARTERS.
  'node:child_process': [
    'server/local/open-window.ts',
    'server/local/supervisor.ts',
    'server/local/system-proxy.ts',
  ],
  // The one listener (createServer), on 127.0.0.1, and the one way a typed
  // command asks it (request), on 127.0.0.1 too.
  'node:http': ['server/local/main.ts', 'server/local/own-copy.ts'],
  // Looking a name up, to refuse private addresses on the hosted site.
  'node:dns': ['server/hosted/public-network.ts'],
  // isIP and BlockList: reading an address, never connecting to one.
  'node:net': ['server/ai/workspace-key.ts', 'server/hosted/public-network.ts'],
  // The computer's own certificates: read and trusted, no connection opened.
  'node:tls': ['server/local/entry.ts', 'server/local/system-certificates.ts'],
  // Sign-in with Google; its requests leave through http/outbound.ts.
  'openid-client': ['server/workspace/google.ts'],
  // Connection settings (a proxy, a certificate). Requests: http/outbound.ts only.
  undici: [
    'server/ai/client.ts',
    'server/hosted/public-network.ts',
    'server/http/outbound.ts',
    'server/http/proxy-agent.ts',
  ],
}

/** What the app in the browser is built from. */
export const BROWSER_MODULES = [
  'lucide-react',
  'react',
  'react-dom/client',
  'recharts',
] as const

/** The file through which every request to another computer leaves. */
export const OUTBOUND_FILE = 'server/http/outbound.ts'

/**
 * The one file through which the `steerloom` commands ask the running
 * Steerloom on this computer. Only ever 127.0.0.1, never through a proxy, and
 * no redirect is followed. The copy first proves that it uses this person's
 * data folder; until then it is shown no key and handed no code.
 */
export const OWN_ADDRESS_FILE = 'server/local/own-copy.ts'

/**
 * The access key `steerloom boards` and `steerloom brief` show
 * (server/local/access-key.ts): every file that uses something of it.
 * One file lets a request in with it: route.ts, two routes that read a saved
 * dashboard's briefing, weekly status and forecast. No setting, no credential
 * and no AI answers to it, and the app in the browser never has it.
 */
export const ACCESS_KEY_USES: Record<string, string[]> = {
  // Lets a request in.
  'server/briefing/route.ts': ['ACCESS_KEY_HEADER'],
  // Hands a command's question to main.ts, which answers it with a proof.
  'server/local/app.ts': ['CHALLENGE_HEADER'],
  // Shows the key to the copy that proved itself.
  'server/local/brief.ts': ['ACCESS_KEY_HEADER'],
  // Makes it at start, removes it at stop, proves that this copy holds it.
  'server/local/main.ts': [
    'ACCESS_KEY_FILE',
    'endAccessKey',
    'newAccessKey',
    'proofOf',
  ],
  // Reads it from the data folder and checks the proof.
  'server/local/own-copy.ts': [
    'ACCESS_KEY_FILE',
    'CHALLENGE_HEADER',
    'proofOf',
    'readAccess',
  ],
}

/**
 * Everything a request can show to be let in, and the file that checks it.
 * Each is compared in constant time by server/http/same-secret.ts.
 */
export const SECRETS_CHECKED: Record<string, string> = {
  'server/briefing/route.ts': 'The access key, for the two briefing routes.',
  'server/local/app.ts': 'The stop code, to stop this copy.',
  'server/local/own-copy.ts':
    'The running copy’s proof, checked by the command that asked for it.',
  'server/workspace/page-key.ts': 'The page’s half of a session.',
  'server/workspace/vite-plugin.ts':
    'The start code, to open the automatic session.',
}

/**
 * Every outside host the shipped code names.
 *  - request: Steerloom's server can send a request there. `off` says what
 *    stops it; `policy` names the policy-file key that does.
 *  - link: shown to the person as a link or opened only when they click.
 *    Steerloom itself sends nothing there.
 *  - example: sample text in a form, a message or the demo. Never contacted.
 */
export type OutsideHost =
  | {
      use: 'request'
      what: string
      off: string
      policy: string
    }
  | { use: 'link' | 'example'; what: string }

export const OUTSIDE_HOSTS: Record<string, OutsideHost> = {
  // The AI service: the person's choice in Settings, one of these or their own.
  'api.anthropic.com': {
    use: 'request',
    what: 'Steerloom AI, when the person chose Anthropic and asks a question.',
    off: 'No AI key saved.',
    policy: 'ai.enabled, ai.allowedHosts',
  },
  'api.openai.com': {
    use: 'request',
    what: 'Steerloom AI, when the person chose OpenAI and asks a question.',
    off: 'No AI key saved.',
    policy: 'ai.enabled, ai.allowedHosts',
  },
  'generativelanguage.googleapis.com': {
    use: 'request',
    what: 'Steerloom AI, when the person chose Google Gemini and asks a question.',
    off: 'No AI key saved.',
    policy: 'ai.enabled, ai.allowedHosts',
  },
  'api.x.ai': {
    use: 'request',
    what: 'Steerloom AI, when the person chose xAI and asks a question.',
    off: 'No AI key saved.',
    policy: 'ai.enabled, ai.allowedHosts',
  },
  // Boards.
  'api.atlassian.com': {
    use: 'request',
    what: 'A Jira Cloud board connected through Atlassian’s own sign-in.',
    off: 'No such connection. It needs STEERLOOM_ATLASSIAN_CLIENT_ID in the settings file.',
    policy: 'boards.allowedHosts',
  },
  'auth.atlassian.com': {
    use: 'request',
    what: 'Atlassian’s sign-in, for a Jira Cloud board connected that way.',
    off: 'No such connection. It needs STEERLOOM_ATLASSIAN_CLIENT_ID in the settings file.',
    policy: 'boards.allowedHosts',
  },
  'dev.azure.com': {
    use: 'request',
    what: 'An Azure DevOps board the person connected.',
    off: 'No Azure DevOps connection.',
    policy: 'boards.allowedHosts',
  },
  'api.trello.com': {
    use: 'request',
    what: 'A Trello board the person connected.',
    off: 'No Trello connection.',
    policy: 'boards.allowedHosts',
  },
  'trello.com': {
    use: 'request',
    what: 'A Trello board connected through Trello’s own sign-in; also links to cards.',
    off: 'No Trello connection.',
    policy: 'boards.allowedHosts',
  },
  // Pull requests.
  'api.github.com': {
    use: 'request',
    what: 'Pull requests of the repositories the person connected.',
    off: 'No GitHub connection.',
    policy: 'codeHosts.allowedHosts',
  },
  // Design files.
  'api.figma.com': {
    use: 'request',
    what: 'Details of the Figma files the person linked.',
    off: 'No Figma connection.',
    policy: 'figma.enabled',
  },
  // Sign-in with Google, only where an installation set it up.
  'accounts.google.com': {
    use: 'request',
    what: 'Sign-in with Google.',
    off: 'Off unless STEERLOOM_GOOGLE_CLIENT_ID is in the settings file. Nobody needs it on their own computer.',
    policy: 'googleSignIn.enabled',
  },
  'oauth2.googleapis.com': {
    use: 'request',
    what: 'Sign-in with Google.',
    off: 'Off unless STEERLOOM_GOOGLE_CLIENT_ID is in the settings file.',
    policy: 'googleSignIn.enabled',
  },
  'www.googleapis.com': {
    use: 'request',
    what: 'Sign-in with Google.',
    off: 'Off unless STEERLOOM_GOOGLE_CLIENT_ID is in the settings file.',
    policy: 'googleSignIn.enabled',
  },
  // The update check; also the address of a GitHub connection and of links.
  'github.com': {
    use: 'request',
    what: 'Asks Steerloom’s releases whether a newer version exists. Nothing about the person or the computer is sent.',
    off: 'STEERLOOM_UPDATE_CHECK=off in the settings file.',
    policy: 'updateCheck',
  },

  // Links the person may open.
  'aistudio.google.com': { use: 'link', what: 'Where to get a Gemini key.' },
  'console.anthropic.com': {
    use: 'link',
    what: 'Where to get an Anthropic key.',
  },
  'console.x.ai': { use: 'link', what: 'Where to get an xAI key.' },
  'platform.openai.com': { use: 'link', what: 'Where to get an OpenAI key.' },
  'id.atlassian.com': {
    use: 'link',
    what: 'Where to create a Jira Cloud API token.',
  },
  'figma.com': { use: 'link', what: 'Recognising a Figma file link.' },
  'nodejs.org': { use: 'link', what: 'Where to get Node.js.' },
  'www.npmjs.com': { use: 'link', what: 'The Steerloom package page.' },

  // Sample text.
  'ai-gateway.yourcompany.com': {
    use: 'example',
    what: 'Sample address in the AI form.',
  },
  'your-name.openai.azure.com': {
    use: 'example',
    what: 'Sample address in the AI form.',
  },
  'your-team.atlassian.net': {
    use: 'example',
    what: 'Sample address in the Jira form.',
  },
  'jira.example.com': {
    use: 'example',
    what: 'Sample address in the Jira form.',
  },
  'example.atlassian.net': { use: 'example', what: 'The demo’s made-up Jira.' },
  'git.example.invalid': {
    use: 'example',
    what: 'The demo’s made-up code host.',
  },
  'placeholder.invalid': {
    use: 'example',
    what: 'A stand-in for reading the path of an address; never contacted.',
  },
  server: {
    use: 'example',
    what: 'Sample Azure DevOps Server address in a message.',
  },
  local: {
    use: 'example',
    what: 'A stand-in for reading the path of a request; never contacted.',
  },
}

/** This computer. */
export const OWN_HOSTS = ['127.0.0.1', 'localhost', '[::1]'] as const

/**
 * Files that put an address together from parts, so its host is not written
 * out in one piece. Each was read: the host comes from the list above, from
 * this computer, or from what the person typed into a connection form.
 */
export const BUILT_ADDRESSES: Record<string, string> = {
  'server/ai/workspace-key.ts':
    'A message that names the “https://” start of an address.',
  'server/http/own-request.ts':
    'This computer’s own address, to compare an Origin with.',
  'server/local/system-proxy.ts':
    'The proxy the computer is set to use, as an address.',
  'server/trello/client.ts': 'trello.com or api.trello.com.',
  'server/workspace/atlassian.ts':
    'A Jira Cloud site’s own address, from Atlassian’s list of the person’s sites.',
  'server/workspace/google.ts': 'This computer’s own address, to return to.',
  'server/workspace/vite-plugin.ts':
    'This computer’s own address, from the request.',
  'src/lib/workspace/azure-devops-url.ts':
    'The Azure DevOps address the person pasted.',
  'src/features/workspace/GithubSettings.tsx':
    'A link to the token page of the GitHub the person named.',
  'src/lib/workspace/item-links.ts':
    'A link to an item on the board the person connected.',
}

/**
 * What a browser tells a page when the person comes back to it, or the
 * computer comes back online, and every file that listens for one of these.
 * None may start a board read: the person did nothing.
 */
export const WAKE_UPS = {
  events: [
    'focus',
    'focusin',
    'online',
    'pageshow',
    'resume',
    'visibilitychange',
  ],
  heardIn: {
    // Asks this computer's Steerloom whether a newer version was found.
    'src/features/workspace/UpdateNotice.tsx': ['online'],
    // Looks at the clock: an all-clear of an earlier day then names that day.
    'src/hooks/useToday.ts': ['visibilitychange', 'focus'],
  } as Record<string, string[]>,
} as const

/**
 * Every timer in the shipped code, by file. None starts a board read or an AI
 * question: each waits inside something the person asked for, updates what
 * is on screen, drops a board from memory, or asks Steerloom's own releases
 * for the newest version.
 */
export const TIMERS: Record<
  string,
  { setTimeout?: number; setInterval?: number; what: string }
> = {
  'server/ai/client.ts': {
    setTimeout: 1,
    what: 'Waits before asking a busy AI service again, and gives up on a silent one, inside one answer the person asked for.',
  },
  'server/ai/vite-plugin.ts': {
    setTimeout: 1,
    what: 'Gathers the words of an answer for a moment before sending them to the page.',
  },
  'server/connections/index.ts': {
    setTimeout: 1,
    what: 'Drops a board from memory ten minutes after it was read. Sends nothing.',
  },
  'server/http/fetch-retry.ts': {
    setTimeout: 2,
    what: 'The wait before a retry, and the time limit of one attempt, inside one read.',
  },
  'server/http/progress.ts': {
    setTimeout: 1,
    what: 'A keep-alive line to the page while a read is running.',
  },
  'server/local/entry.ts': {
    setTimeout: 1,
    what: 'A short pause while an earlier install stops.',
  },
  'server/local/main.ts': {
    setTimeout: 2,
    what: 'Stopping: a moment for the last answer to leave, and a limit on closing.',
  },
  'server/local/stop.ts': {
    setTimeout: 1,
    what: 'steerloom stop: waits until that Steerloom no longer answers, for at most five seconds.',
  },
  'server/local/update-check.ts': {
    setInterval: 1,
    what: 'The hourly update check: asks Steerloom’s releases for the newest version. No board, no AI. Off with STEERLOOM_UPDATE_CHECK=off or the policy file.',
  },
  'src/components/FeedbackButton.tsx': {
    setTimeout: 1,
    what: 'Hides the thank-you line.',
  },
  'src/components/feedback-nudge.ts': {
    setTimeout: 2,
    what: 'Shows the “was this useful?” question once, at a quiet moment.',
  },
  'src/components/ui/FloatingNavigation.tsx': {
    setTimeout: 1,
    what: 'Drawing: a stand-in for the browser’s animation frame.',
  },
  'src/components/ui/ProgressStatus.tsx': {
    setInterval: 1,
    what: 'Counts the seconds shown while a read is running.',
  },
  'src/features/analysis/AgentActivity.tsx': {
    setInterval: 1,
    what: 'Counts the seconds shown while an answer is being written.',
  },
  'src/features/analysis/AiChatPanel.tsx': {
    setTimeout: 1,
    what: 'A pause inside one answer the person asked for.',
  },
  'src/features/workspace/AiKeyForm.tsx': {
    setTimeout: 1,
    what: 'Says, after ten seconds, which address the check of a key still waits for. Sends nothing.',
  },
  'src/features/workspace/UpdateNotice.tsx': {
    setInterval: 1,
    what: 'Re-reads, hourly, what this computer’s Steerloom knows about a newer version.',
  },
  'src/features/workspace/use-team-cards.ts': {
    setTimeout: 2,
    what: 'How long the opening screen waits for what it has already asked: for a slow board, before the others are put in order, and for GitHub, before a card is shown without the pull requests.',
  },
  'src/features/workspace/WorkspaceHome.tsx': {
    setTimeout: 2,
    what: 'Scrolls to the sources or to the list of boards, with the keyboard.',
  },
  'src/features/workspace/landing/AssistantSection.tsx': {
    setTimeout: 1,
    what: 'The animation on the hosted site’s front page.',
  },
  'src/features/workspace/local/InstallGuide.tsx': {
    setInterval: 1,
    what: 'Plays the set-up guide’s animation.',
  },
  'src/features/workspace/use-hosted-reach.ts': {
    setTimeout: 1,
    what: 'Hosted site only: waits for a pause in typing before checking an address.',
  },
  'src/hooks/useCopied.ts': {
    setTimeout: 1,
    what: 'Returns a Copy button to its label.',
  },
  'src/hooks/useSettled.ts': {
    setTimeout: 1,
    what: 'The forecast card: waits for a pause in typing before a screen reader hears the new answer. Sends nothing.',
  },
}

/**
 * Every form that takes a token, a key or a password, and what sends it. A
 * secret that is typed leaves with a press on that button and with nothing
 * else: not while it is typed, not when its field is left, and not when
 * something else in the form changes.
 */
export const SECRET_FORMS: Record<string, string> = {
  'src/features/workspace/AiKeyForm.tsx':
    'Check and save: the AI key, to the service or the address the form names beside the button.',
  'src/features/workspace/FigmaSettings.tsx':
    'Check and save: the Figma token. Shown only where an earlier version saved one.',
  'src/features/workspace/GithubSettings.tsx':
    'Check and save: the GitHub token, to the GitHub address in the form.',
  'src/features/workspace/HostedAccountSetup.tsx':
    'Hosted site only: signing in, creating an account and choosing a new password.',
  'src/features/workspace/SignIn.tsx':
    'Signing in, where a local account is used.',
  'src/features/workspace/WorkspaceHome.tsx':
    'Connect: the token of a board, to the address in the form.',
}

/**
 * Functions that write, create, move or remove files. The server files that
 * use one, and what for. Everything is inside Steerloom's own folder
 * (~/.steerloom, or STEERLOOM_HOME) unless said otherwise.
 */
export const FILE_WRITERS: Record<string, { uses: string[]; what: string }> = {
  'server/local/access-key.ts': {
    uses: ['chmodSync', 'mkdirSync', 'rmSync', 'writeFileSync'],
    what: 'The access key of the running Steerloom, readable only by this computer user. New at every start, removed at stop.',
  },
  'server/local/entry.ts': {
    uses: ['mkdirSync', 'rmSync'],
    what: 'Creates Steerloom’s folder on a first start. `steerloom uninstall` removes it, when the person asks.',
  },
  'server/local/home.ts': {
    uses: ['cpSync', 'mkdirSync', 'rmSync'],
    what: 'Brings the boards and settings of an earlier install into Steerloom’s folder, once, and removes that install’s icon.',
  },
  'server/local/main.ts': {
    uses: ['rmSync', 'writeFileSync'],
    what: 'The start page that opens the automatic session, removed once used.',
  },
  'server/local/open-window.ts': {
    uses: ['mkdirSync', 'writeFileSync'],
    what: 'A small page that says why Steerloom could not start.',
  },
  'server/local/start-code.ts': {
    uses: ['chmodSync', 'mkdirSync', 'rmSync', 'writeFileSync'],
    what: 'The one-time start and stop codes, readable only by this computer user.',
  },
  'server/local/supervisor.ts': {
    uses: ['fchmodSync', 'mkdirSync', 'openSync', 'renameSync'],
    what: 'The log file, opened to add lines and readable by this computer user only. Past a fixed size it is renamed to steerloom.log.1 and a new one begins.',
  },
  'server/workspace/sessions.ts': {
    uses: ['mkdirSync', 'renameSync', 'writeFileSync'],
    what: 'The session list: a fingerprint of each session, whose it is and when it ends. Emptied at every start.',
  },
  'server/workspace/store.ts': {
    uses: ['mkdirSync', 'renameSync', 'writeFileSync'],
    what: 'The workspace file and the key that encrypts the secrets in it.',
  },
}

/**
 * Every file that writes a line to the log (steerloom.log), and what the line
 * holds: times, counts, settings in force and the kinds of errors. Never an
 * item key, a title, a person's name, a credential, or the text of a question
 * or an answer. Each line is one text; log.ts adds the time and writes an
 * error or an object handed to it by its kind only.
 */
export const LOG_WRITERS: Record<string, string> = {
  'server/ai/client.ts':
    'An AI request that failed, was sent again, or was refused streaming or tools: the kind of failure, the seconds it took and the size sent.',
  'server/ai/vite-plugin.ts':
    'One line per AI answer: the outcome, the model’s name, seconds, and counts of model calls, board reads and tokens.',
  'server/briefing/service.ts':
    'One line per briefing, weekly status or forecast printed with `steerloom brief`: the count of items, seconds.',
  'server/connections/index.ts':
    'One line per board read: the provider, counts of items and changes, seconds. A read that failed: the kind of error.',
  'server/github/workspace-github.ts':
    'A pull-request read: counts of repositories, pull requests and branches, seconds.',
  'server/http/keep-serving.ts':
    'An unexpected error: its kind and its place in the code.',
  'server/http/public-error.ts':
    'An error whose text is not shown to the person: its kind and its place in the code.',
  'server/local/entry.ts':
    'What the `steerloom` command says in the terminal, a printed briefing included. Not written to the log.',
  'server/local/main.ts':
    'Start and stop, the address Steerloom runs at, the policy file with its rules, and the proxy the computer’s settings name.',
}

/**
 * The chat of the open briefing, which the server keeps in its memory between
 * requests and nowhere else. (The other board content it holds is its copy of
 * a board it read, for ten minutes: connections/index.ts.) The file that holds it imports no code
 * at all, so it can reach no file, no other computer and no other program.
 * Only the first file below creates the store, and of what is kept it can
 * only forget or move a chat; only the second reads one, to answer the page.
 * Neither of the two writes a file or a log line with it.
 */
export const KEPT_IN_MEMORY = {
  store: 'server/ai/kept-chat.ts',
  createdIn: 'server/workspace/vite-plugin.ts',
  readIn: 'server/ai/vite-plugin.ts',
  what: 'One chat per session, for the dashboard it belongs to: forgotten eight hours after its first question, at sign-out, when another dashboard is opened, and when Steerloom stops.',
} as const

/** What the app keeps in the browser's own storage, by file. Never board content. */
export const BROWSER_STORAGE: Record<
  string,
  { where: 'localStorage' | 'sessionStorage'; holds: string }
> = {
  'src/App.tsx': {
    where: 'localStorage',
    holds: 'Hosted site: which saved dashboard was open last: its id.',
  },
  'src/components/feedback-nudge.ts': {
    where: 'localStorage',
    holds: 'That the “was this useful?” question was already asked.',
  },
  'src/features/analysis/AiChatPanel.tsx': {
    where: 'localStorage',
    holds:
      'That the person turned off board reading for Steerloom AI: off or nothing.',
  },
  'src/features/analysis/motion.ts': {
    where: 'sessionStorage',
    holds: 'That the figures’ opening animation already played.',
  },
  'src/features/workspace/UpdateNotice.tsx': {
    where: 'localStorage',
    holds: 'Which version the person chose to hear about later.',
  },
  'src/lib/usage/track.ts': {
    where: 'localStorage',
    holds: 'Hosted site: how the visitor arrived (a campaign name).',
  },
  'src/lib/workspace/page-key-store.ts': {
    where: 'localStorage',
    holds:
      'The page key: the page’s half of the open session (page-key.ts). It opens nothing without the session cookie, which no page can read, and nothing at all once Steerloom has stopped.',
  },
}

/** The shapes Steerloom writes to its workspace file, and the secrets it encrypts into it. */
export const STORED_SHAPES = [
  ['server/workspace/store.ts', 'StoredData'],
  ['server/workspace/store.ts', 'ConnectionSecret'],
  ['server/ai/workspace-key.ts', 'AiKeySecret'],
  ['server/github/workspace-github.ts', 'GithubSecret'],
  ['server/figma/workspace-figma.ts', 'FigmaSecret'],
  ['server/workspace/sessions.ts', 'Session'],
] as const

/**
 * Every field those shapes can hold. Settings, connections and the person's
 * own choices: no item, no title, no description, no comment and no name of
 * anyone on a board. `teamNotes` is what the person typed into Steerloom.
 */
export const STORED_FIELDS = [
  // Who uses this copy.
  'StoredData.users',
  'StoredData.users[].id',
  'StoredData.users[].username',
  'StoredData.users[].workspaceName',
  'StoredData.users[].needsWorkspaceName',
  'StoredData.users[].localOwner',
  'StoredData.users[].salt',
  'StoredData.users[].passwordHash',
  'StoredData.users[].google',
  'StoredData.users[].google.email',
  'StoredData.users[].google.subject',
  // Connections: a name, the kind, and the secret, encrypted.
  'StoredData.users[].connections',
  'StoredData.users[].connections[].id',
  'StoredData.users[].connections[].name',
  'StoredData.users[].connections[].provider',
  'StoredData.users[].connections[].jiraEdition',
  'StoredData.users[].connections[].projectKey',
  'StoredData.users[].connections[].encrypted',
  // Saved dashboards: which board, and how the person set the view.
  'StoredData.users[].dashboards',
  'StoredData.users[].dashboards[].id',
  'StoredData.users[].dashboards[].name',
  'StoredData.users[].dashboards[].provider',
  'StoredData.users[].dashboards[].connectionId',
  'StoredData.users[].dashboards[].projectKey',
  'StoredData.users[].dashboards[].boardId',
  'StoredData.users[].dashboards[].reviewMode',
  'StoredData.users[].dashboards[].metrics',
  'StoredData.users[].dashboards[].figmaFiles',
  'StoredData.users[].dashboards[].teamNotes',
  'StoredData.users[].dashboards[].filters',
  'StoredData.users[].dashboards[].filters.windowDays',
  'StoredData.users[].dashboards[].filters.selectedColumnIds',
  'StoredData.users[].dashboards[].filters.ticketTypes',
  'StoredData.users[].dashboards[].filters.serviceExpectation',
  'StoredData.users[].dashboards[].filters.serviceExpectation.days',
  'StoredData.users[].dashboards[].filters.serviceExpectation.targetPercent',
  // Steerloom AI: which service and model; the key, encrypted.
  'StoredData.users[].ai',
  'StoredData.users[].ai.provider',
  'StoredData.users[].ai.model',
  'StoredData.users[].ai.endpointHost',
  'StoredData.users[].ai.encrypted',
  // GitHub: which repositories, what the token can read; the token, encrypted.
  'StoredData.users[].github',
  'StoredData.users[].github.host',
  'StoredData.users[].github.repositories',
  'StoredData.users[].github.classic',
  'StoredData.users[].github.expiresAt',
  'StoredData.users[].github.checkedAt',
  'StoredData.users[].github.checks',
  'StoredData.users[].github.checks[].name',
  'StoredData.users[].github.checks[].read',
  'StoredData.users[].github.checks[].linked',
  'StoredData.users[].github.checks[].unlinked',
  'StoredData.users[].github.encrypted',
  // Figma: connected or not; the token, encrypted.
  'StoredData.users[].figma',
  'StoredData.users[].figma.connected',
  'StoredData.users[].figma.encrypted',

  // Inside `encrypted`: a board connection.
  'ConnectionSecret.provider',
  'ConnectionSecret.name',
  'ConnectionSecret.baseUrl',
  'ConnectionSecret.token',
  'ConnectionSecret.apiKey',
  'ConnectionSecret.email',
  'ConnectionSecret.projectKey',
  'ConnectionSecret.project',
  'ConnectionSecret.jiraEdition',
  'ConnectionSecret.cloudId',
  'ConnectionSecret.localId',
  'ConnectionSecret.refreshToken',
  'ConnectionSecret.expiresAt',
  // Inside `encrypted`: the AI service.
  'AiKeySecret.provider',
  'AiKeySecret.endpoint',
  'AiKeySecret.format',
  'AiKeySecret.keyHeader',
  'AiKeySecret.model',
  'AiKeySecret.apiKey',
  // Inside `encrypted`: GitHub.
  'GithubSecret.baseUrl',
  'GithubSecret.token',
  'GithubSecret.repositories',
  'GithubSecret.classic',
  'GithubSecret.expiresAt',
  'GithubSecret.checkedAt',
  'GithubSecret.checks',
  'GithubSecret.checks[].name',
  'GithubSecret.checks[].read',
  'GithubSecret.checks[].linked',
  'GithubSecret.checks[].unlinked',
  // Inside `encrypted`: Figma.
  'FigmaSecret.token',

  // The session list.
  'Session.userId',
  'Session.expires',
  'Session.automatic',
] as const
