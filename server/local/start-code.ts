import { randomBytes } from 'node:crypto'
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname } from 'node:path'

/*
 * Short-lived codes kept in a file only this computer user can read.
 *
 * The start code opens the automatic session: `steerloom` writes a fresh code
 * into a start page in the data folder, and that page sends it (main.ts). The
 * browser is given the page's file address, never the code. A code works once
 * and only for START_CODE_MS after it was written, so a copy found later is
 * already used or expired.
 *
 * The stop code lets `steerloom stop` ask the running Steerloom to stop,
 * without finding and killing its process.
 */
export const START_CODE_MS = 2 * 60 * 1000

interface StoredCode {
  code: string
  issuedAt: number
}

/** Writes a fresh code to `file`, readable by this computer user only. */
export function issueCode(file: string, now = Date.now()): string {
  const code = randomBytes(32).toString('hex')
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  writeFileSync(
    file,
    JSON.stringify({ code, issuedAt: now } satisfies StoredCode),
    {
      mode: 0o600,
    },
  )
  chmodSync(file, 0o600)
  return code
}

/** The code in `file` while it is fresh; '' when missing, old or unreadable. */
export function currentCode(file: string, now = Date.now()): string {
  try {
    const stored = JSON.parse(readFileSync(file, 'utf8')) as Partial<StoredCode>
    if (
      typeof stored.code !== 'string' ||
      stored.code.length < 32 ||
      typeof stored.issuedAt !== 'number' ||
      now - stored.issuedAt > START_CODE_MS ||
      stored.issuedAt > now + 5_000
    )
      return ''
    return stored.code
  } catch {
    return ''
  }
}

/** Ends a code once it has been used. */
export function useCode(file: string): void {
  rmSync(file, { force: true })
}
