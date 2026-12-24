import { createHash, randomBytes } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

/** A session started with a username and password, or with Google. */
export const SESSION_LIFETIME = 8 * 60 * 60 * 1000
/**
 * The automatic session `steerloom` opens on the person's own computer, with
 * nothing to type: it lasts until Steerloom stops, or 30 days without use.
 */
export const AUTOMATIC_SESSION_LIFETIME = 30 * 24 * 60 * 60 * 1000
/** An automatic session's end moves at most this often, to spare the file. */
const RENEW_AFTER = 60 * 60 * 1000
export interface Session {
  userId: string
  expires: number
  /** Opened by `steerloom` on this computer, not by a password or Google. */
  automatic?: boolean
}
const lifetimeOf = (session: { automatic?: boolean }) =>
  session.automatic ? AUTOMATIC_SESSION_LIFETIME : SESSION_LIFETIME
/** A live automatic session that was last renewed more than an hour ago. */
const renewalDue = (session: Session, now: number) =>
  session.automatic === true &&
  session.expires > now &&
  session.expires - now <= AUTOMATIC_SESSION_LIFETIME - RENEW_AFTER

// Only hashes of random application-session cookies are persisted. Google
// tokens and ongoing OAuth transactions never enter this file.
export class LocalSessions {
  private readonly file: string
  constructor(directory: string) {
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    this.file = join(directory, 'sessions.json')
  }
  get(token: string): Session | undefined {
    if (!/^[a-f0-9]{64}$/.test(token)) return undefined
    return this.read()[this.digest(token)]
  }
  set(token: string, session: Session) {
    if (
      !/^[a-f0-9]{64}$/.test(token) ||
      !session.userId ||
      !Number.isFinite(session.expires) ||
      session.expires <= Date.now() ||
      session.expires > Date.now() + lifetimeOf(session)
    )
      throw new Error('Could not create a valid session.')
    const sessions = this.read()
    if (Object.keys(sessions).length >= 1000)
      throw new Error(
        'Too many active sessions. Sign out of an existing session or try again later.',
      )
    sessions[this.digest(token)] = {
      userId: session.userId,
      expires: session.expires,
      ...(session.automatic ? { automatic: true } : {}),
    }
    this.write(sessions)
  }
  /**
   * Keeps an automatic session while Steerloom is used: its end moves to 30
   * days from now, at most once an hour. True when it moved, so the cookie
   * can follow. `known` is the session as just read, which settles most
   * requests without opening the file again. A session started with a
   * password or Google is never extended.
   */
  renew(token: string, known: Session, now = Date.now()): boolean {
    if (!renewalDue(known, now)) return false
    const sessions = this.read()
    const stored = sessions[this.digest(token)]
    if (!stored || !renewalDue(stored, now)) return false
    stored.expires = now + AUTOMATIC_SESSION_LIFETIME
    this.write(sessions)
    return true
  }
  delete(token: string) {
    const sessions = this.read()
    const digest = this.digest(token)
    if (!(digest in sessions)) return
    delete sessions[digest]
    this.write(sessions)
  }
  /** Ends every session. */
  clear() {
    if (Object.keys(this.read()).length) this.write({})
  }
  /**
   * A name for a session that is not its cookie: the same hash the file
   * holds. For what is kept in memory per session, so no cookie value sits
   * there.
   */
  id(token: string): string {
    return this.digest(token)
  }
  private digest(token: string) {
    return createHash('sha256').update(token).digest('hex')
  }
  private read(): Record<string, Session> {
    const sessions = Object.create(null) as Record<string, Session>
    if (!existsSync(this.file)) return sessions
    try {
      if (statSync(this.file).size > 1024 * 1024) return sessions
      const value: unknown = JSON.parse(readFileSync(this.file, 'utf8'))
      if (!value || typeof value !== 'object' || Array.isArray(value))
        return sessions
      for (const [key, entry] of Object.entries(value)) {
        if (!/^[a-f0-9]{64}$/.test(key) || !entry || typeof entry !== 'object')
          continue
        const item = entry as Record<string, unknown>
        const automatic = item.automatic === true
        if (
          typeof item.userId !== 'string' ||
          !item.userId ||
          item.userId.length > 100 ||
          typeof item.expires !== 'number' ||
          !Number.isFinite(item.expires) ||
          item.expires <= Date.now() ||
          item.expires > Date.now() + lifetimeOf({ automatic })
        )
          continue
        sessions[key] = {
          userId: item.userId,
          expires: item.expires,
          ...(automatic ? { automatic } : {}),
        }
      }
      return Object.keys(sessions).length <= 1000
        ? sessions
        : (Object.create(null) as Record<string, Session>)
    } catch {
      return sessions
    } // Corrupt/unreadable session files fail closed.
  }
  private write(sessions: Record<string, Session>) {
    const temporary = `${this.file}.${randomBytes(8).toString('hex')}.tmp`
    writeFileSync(temporary, JSON.stringify(sessions), {
      mode: 0o600,
      flag: 'wx',
    })
    renameSync(temporary, this.file)
  }
}
