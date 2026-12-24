import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, win32 } from 'node:path'
import { pathToFileURL } from 'node:url'

/*
 * Opening Steerloom's window, and saying on screen why it could not start.
 * Only the browser is started, by its own program file, or the system's
 * opener on macOS (open) and Linux (xdg-open). Never a command shell or a
 * script host (cmd, PowerShell, osascript): security tools on company
 * computers flag a server that starts one. A message is a small page shown
 * in that same window, not a system dialog.
 */

export interface Launch {
  file: string
  args: string[]
}

/** Edge and Chrome where their installers put them on Windows. */
function windowsBrowsers(env: NodeJS.ProcessEnv): string[] {
  const roots = [
    env['ProgramFiles(x86)'],
    env.ProgramFiles,
    env.LOCALAPPDATA,
  ].filter((root): root is string => Boolean(root))
  return [
    ...roots.map((root) =>
      join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    ),
    ...roots.map((root) =>
      join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ),
  ]
}

/**
 * The system's own opener on macOS, by its full path: a bare name would be
 * looked up along the PATH. Linux has no one place for xdg-open, so there it
 * is found by name.
 */
const MAC_OPEN = '/usr/bin/open'

/** What to try, in order, to open `target` in an app window or the browser. */
export function windowLaunches(
  target: string,
  {
    platform = process.platform,
    env = process.env,
    exists = existsSync,
  }: {
    platform?: NodeJS.Platform
    env?: NodeJS.ProcessEnv
    exists?: (path: string) => boolean
  } = {},
): Launch[] {
  if (platform === 'darwin') {
    for (const app of ['Google Chrome', 'Microsoft Edge'])
      if (exists(`/Applications/${app}.app`))
        return [
          { file: MAC_OPEN, args: ['-na', app, '--args', `--app=${target}`] },
        ]
    return [{ file: MAC_OPEN, args: [target] }]
  }
  if (platform === 'win32') {
    const browser = windowsBrowsers(env).find((path) => exists(path))
    return [
      ...(browser ? [{ file: browser, args: [`--app=${target}`] }] : []),
      // The default browser, through the Windows shell's own program.
      {
        file: win32.join(
          env.SystemRoot?.trim() || 'C:\\Windows',
          'explorer.exe',
        ),
        args: [target],
      },
    ]
  }
  return [{ file: 'xdg-open', args: [target] }]
}

/** Opens Steerloom in an app window (Chrome or Edge) or the default browser. */
export function openApp(target: string): boolean {
  for (const { file, args } of windowLaunches(target)) {
    try {
      const child = spawn(file, args, { stdio: 'ignore', detached: true })
      child.on('error', () => {})
      child.unref()
      return true
    } catch {
      // Try the next way.
    }
  }
  return false
}

const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        character
      ]!,
  )

/** A small page that says why Steerloom could not start. */
export function messagePage(message: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Steerloom</title>
<style>
  body { font: 16px/1.5 system-ui, sans-serif; margin: 0; display: grid; place-items: center; min-height: 100vh; background: #f6f7fb; color: #141a2e; }
  main { max-width: 32rem; margin: 1.5rem; padding: 1.5rem 1.75rem; background: #fff; border-radius: 14px; box-shadow: 0 6px 24px rgba(20, 26, 46, .08); }
  h1 { font-size: 1.15rem; margin: 0 0 .5rem; }
  p { margin: 0; }
</style>
</head>
<body>
<main>
<h1>Steerloom could not start</h1>
<p>${escapeHtml(message)}</p>
</main>
</body>
</html>
`
}

/**
 * Shows a message in the browser window. The page is written to `folder`
 * and opened from there. The log has the message too.
 */
export function showMessage(message: string, folder: string): boolean {
  try {
    mkdirSync(folder, { recursive: true })
    const page = join(folder, 'steerloom-message.html')
    writeFileSync(page, messagePage(message), { mode: 0o600 })
    return openApp(pathToFileURL(page).href)
  } catch {
    return false
  }
}

/**
 * The page the launcher opens to sign in: it posts the start code to
 * Steerloom as a form, so the code is in this private file and the request
 * body, never in the command line that opens the browser or in its history.
 */
export function startPage(action: string, code: string): string {
  if (!/^http:\/\/127\.0\.0\.1:\d{1,5}\/api\/auth\/start$/.test(action))
    throw new Error('Invalid start address.')
  if (!/^[0-9a-f]{32,128}$/.test(code)) throw new Error('Invalid start code.')
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="referrer" content="no-referrer">
<title>Opening Steerloom…</title>
</head>
<body>
<form method="post" action="${action}">
<input type="hidden" name="code" value="${code}">
<noscript><button type="submit">Open Steerloom</button></noscript>
</form>
<script>document.forms[0].submit()</script>
</body>
</html>
`
}
