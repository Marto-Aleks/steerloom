import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { extractTarGz, PackageError } from './tar'

let work: string
beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'steerloom-tar-'))
})
afterEach(() => rmSync(work, { recursive: true, force: true }))

/** A package made by this computer's own tar, as the release build does. */
function realPackage(files: Record<string, string>): Buffer {
  const source = join(work, 'source')
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(source, 'steerloom-local', path, '..'), { recursive: true })
    writeFileSync(join(source, 'steerloom-local', path), content)
  }
  const archive = join(work, 'package.tar.gz')
  execFileSync('tar', ['-czf', archive, '-C', source, 'steerloom-local'])
  return readFileSync(archive)
}

/** One hand-written ustar entry, for packages a real tar would not make. */
function entry(name: string, content = '', type = '0'): Buffer {
  const header = Buffer.alloc(512)
  header.write(name, 0, 100)
  header.write('0000644\0', 100)
  header.write(`${content.length.toString(8).padStart(11, '0')}\0`, 124)
  header.write('00000000000\0', 136)
  header.write(type, 156)
  header.write('ustar\0', 257)
  header.write('00', 263)
  header.fill(' ', 148, 156)
  let sum = 0
  for (const byte of header) sum += byte
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148)
  const body = Buffer.alloc(Math.ceil(content.length / 512) * 512)
  body.write(content)
  return Buffer.concat([header, body])
}
const pack = (...entries: Buffer[]) =>
  gzipSync(Buffer.concat([...entries, Buffer.alloc(1024)]))

it('unpacks the package a real tar program makes, long names included', () => {
  const long = `dist/assets/${'a'.repeat(120)}.js`
  const archive = realPackage({
    'server.mjs': 'console.log(1)',
    'dist/index.html': '<!doctype html>',
    [long]: 'long',
  })
  const target = join(work, 'out')
  expect(extractTarGz(archive, target).files).toBe(3)
  expect(
    readFileSync(join(target, 'steerloom-local', 'server.mjs'), 'utf8'),
  ).toBe('console.log(1)')
  expect(readFileSync(join(target, 'steerloom-local', long), 'utf8')).toBe(
    'long',
  )
})

it('refuses paths that would land outside the package folder', () => {
  for (const name of [
    'steerloom-local/../evil.txt',
    '/etc/evil.txt',
    'other-folder/server.mjs',
    'steerloom-local\\..\\evil.txt',
  ]) {
    expect(
      () => extractTarGz(pack(entry(name, 'x')), join(work, 'out')),
      name,
    ).toThrow(PackageError)
  }
  expect(existsSync(join(work, 'evil.txt'))).toBe(false)
})

it('refuses links and other entries that are not plain files or folders', () => {
  expect(() =>
    extractTarGz(
      pack(entry('steerloom-local/link', '', '2')),
      join(work, 'out'),
    ),
  ).toThrow(/type "2"/)
  // A real tar keeps a symbolic link as a link: refused too.
  const source = join(work, 'source', 'steerloom-local')
  mkdirSync(source, { recursive: true })
  writeFileSync(join(source, 'server.mjs'), 'x')
  symlinkSync('/etc/hosts', join(source, 'hosts'))
  const archive = join(work, 'linked.tar.gz')
  execFileSync('tar', [
    '-czf',
    archive,
    '-C',
    join(work, 'source'),
    'steerloom-local',
  ])
  expect(() => extractTarGz(readFileSync(archive), join(work, 'out'))).toThrow(
    PackageError,
  )
})

it('refuses a download that is not a package, or is cut off', () => {
  expect(() =>
    extractTarGz(Buffer.from('not a package'), join(work, 'out')),
  ).toThrow(PackageError)
  const whole = Buffer.concat([
    entry('steerloom-local/server.mjs', 'x'.repeat(2000)),
  ])
  expect(() =>
    extractTarGz(gzipSync(whole.subarray(0, 900)), join(work, 'out')),
  ).toThrow(/cut off/)
})

it('leaves out macOS resource forks', () => {
  const target = join(work, 'out')
  extractTarGz(
    pack(
      entry('steerloom-local/server.mjs', 'x'),
      entry('steerloom-local/._server.mjs', 'fork'),
    ),
    target,
  )
  expect(existsSync(join(target, 'steerloom-local', '._server.mjs'))).toBe(
    false,
  )
})
