import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve, sep } from 'node:path'
import { gunzipSync } from 'node:zlib'

/*
 * Unpacks Steerloom's own package (steerloom-local.tar.gz) in this process,
 * so an update needs no tar program and no shell. It reads plain files and
 * folders only, in the ustar, pax and GNU forms that the tar programs on
 * macOS and Linux write, and refuses anything else: links, devices, paths
 * outside the one top folder, or a package larger than the limits below.
 */

const BLOCK = 512
/** The package is a few megabytes; anything near this is not ours. */
const MAX_UNPACKED_BYTES = 300 * 1024 * 1024
const MAX_ENTRIES = 20_000

export class PackageError extends Error {}

function text(block: Buffer, start: number, length: number): string {
  const field = block.subarray(start, start + length)
  const end = field.indexOf(0)
  return field.subarray(0, end < 0 ? field.length : end).toString('utf8')
}

function octal(block: Buffer, start: number, length: number): number {
  // A set high bit means a base-256 size: only for files far past our limits.
  if (block[start]! & 0x80) throw new PackageError('An entry is too large.')
  const value = text(block, start, length).trim()
  if (!/^[0-7]*$/.test(value)) throw new PackageError('A size is unreadable.')
  return value ? parseInt(value, 8) : 0
}

/** "len key=value\n" records: only the path matters here. */
function paxPath(data: Buffer): string | undefined {
  let path: string | undefined
  let offset = 0
  while (offset < data.length) {
    const space = data.indexOf(0x20, offset)
    if (space < 0) break
    const length = Number(data.subarray(offset, space).toString('ascii'))
    if (!Number.isInteger(length) || length <= 0) break
    const record = data
      .subarray(space + 1, offset + length - 1)
      .toString('utf8')
    const equals = record.indexOf('=')
    if (equals > 0 && record.slice(0, equals) === 'path')
      path = record.slice(equals + 1)
    offset += length
  }
  return path
}

/**
 * A path inside the package as a list of names, or null for entries that are
 * not part of the app (macOS resource forks). Throws for anything that could
 * land outside `top`.
 */
function safeParts(path: string, top: string): string[] | null {
  const parts = path.split('/').filter((part) => part && part !== '.')
  if (!parts.length) return null
  if (path.startsWith('/') || path.includes('\\') || parts.includes('..'))
    throw new PackageError(`The package has an unsafe path: ${path}`)
  // macOS tar adds these beside each entry, the top folder included.
  if (parts.some((part) => part.startsWith('._'))) return null
  if (parts[0] !== top)
    throw new PackageError(`The package has an unexpected path: ${path}`)
  return parts
}

/** Unpacks the gzipped tar into `target`; every entry must sit under `top`. */
export function extractTarGz(
  archive: Buffer,
  target: string,
  top = 'steerloom-local',
): { files: number } {
  let tar: Buffer
  try {
    tar = gunzipSync(archive, { maxOutputLength: MAX_UNPACKED_BYTES })
  } catch {
    throw new PackageError('The package could not be unpacked.')
  }
  const root = resolve(target)
  let offset = 0
  let files = 0
  let entries = 0
  let nextPath: string | undefined
  while (offset + BLOCK <= tar.length) {
    const header = tar.subarray(offset, offset + BLOCK)
    if (header.every((byte) => byte === 0)) break
    if (++entries > MAX_ENTRIES) throw new PackageError('Too many entries.')
    const size = octal(header, 124, 12)
    const type = String.fromCharCode(header[156]!)
    const dataStart = offset + BLOCK
    const dataEnd = dataStart + size
    if (dataEnd > tar.length) throw new PackageError('The package is cut off.')
    const data = tar.subarray(dataStart, dataEnd)
    offset = dataStart + Math.ceil(size / BLOCK) * BLOCK

    // Headers that describe the next entry, or the archive as a whole.
    if (type === 'x') {
      nextPath = paxPath(data) ?? nextPath
      continue
    }
    if (type === 'L') {
      nextPath = text(data, 0, data.length)
      continue
    }
    if (type === 'g') continue

    const prefix =
      text(header, 257, 6) === 'ustar' ? text(header, 345, 155) : ''
    const name = text(header, 0, 100)
    const path = nextPath ?? (prefix ? `${prefix}/${name}` : name)
    nextPath = undefined
    const parts = safeParts(path, top)
    if (!parts) continue
    const destination = resolve(root, ...parts)
    if (!destination.startsWith(root + sep))
      throw new PackageError(`The package has an unsafe path: ${path}`)
    if (type === '5') {
      mkdirSync(destination, { recursive: true })
    } else if (type === '0' || type === '\0' || type === '7') {
      mkdirSync(dirname(destination), { recursive: true })
      writeFileSync(destination, data, { mode: 0o644 })
      files += 1
    } else {
      throw new PackageError(`The package has an entry of type "${type}".`)
    }
  }
  return { files }
}
