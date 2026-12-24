// @vitest-environment node
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import {
  bundledPackages,
  coveredLicense,
  describePackage,
  packageFolder,
  thirdPartyLicenses,
  thirdPartyLicensesPlugin,
  THIRD_PARTY_FILE,
} from './third-party-licenses'

const root = resolve(import.meta.dirname, '..', '..')
const modules = join(root, 'node_modules')

it('finds the package a bundled module comes from', () => {
  expect(packageFolder('/work/app/node_modules/react/index.js')).toBe(
    '/work/app/node_modules/react',
  )
  // A scoped package, a marker in front and a query behind.
  expect(
    packageFolder(
      '\0/work/app/node_modules/@reduxjs/toolkit/dist/index.js?commonjs-module',
    ),
  ).toBe('/work/app/node_modules/@reduxjs/toolkit')
  // A package inside another package is itself.
  expect(
    packageFolder('/work/app/node_modules/recharts/node_modules/immer/a.mjs'),
  ).toBe('/work/app/node_modules/recharts/node_modules/immer')
  expect(packageFolder('C:\\work\\app\\node_modules\\undici\\index.js')).toBe(
    'C:\\work\\app\\node_modules\\undici',
  )
  // Steerloom's own files and the bundler's helpers are no package.
  expect(packageFolder('/work/app/src/main.tsx')).toBeUndefined()
  expect(packageFolder('\0commonjsHelpers.js')).toBeUndefined()
  expect(packageFolder('\0vite/preload-helper.js')).toBeUndefined()
})

it('accepts only licences on the reviewed list', () => {
  for (const covered of ['MIT', 'ISC', 'Apache-2.0', '(MIT AND ISC)'])
    expect(coveredLicense(covered)).toBe(true)
  for (const other of [
    '',
    'GPL-3.0-only',
    'MIT OR GPL-3.0-only',
    'MPL-2.0',
    'SEE LICENSE IN LICENSE.md',
    'UNLICENSED',
  ])
    expect(coveredLicense(other)).toBe(false)
})

it('carries each library’s notice and licence, word for word', () => {
  const react = describePackage(join(modules, 'react'))
  expect(react.name).toBe('react')
  expect(react.license).toBe('MIT')
  expect(react.text).toContain('Copyright (c) Meta Platforms')
  expect(react.text).toContain(
    readFileSync(join(modules, 'react', 'LICENSE'), 'utf8').trim(),
  )

  const packages = bundledPackages([
    join(modules, 'react', 'index.js'),
    join(modules, 'react', 'jsx-runtime.js'),
    join(modules, 'recharts', 'es6', 'index.js'),
    join(root, 'src', 'main.tsx'),
  ])
  // Each package once, by name; Steerloom's own file is none.
  expect(packages.map((item) => item.name)).toEqual(['react', 'recharts'])
  const text = thirdPartyLicenses('the Steerloom app', packages)
  expect(text).toContain('Third-party software in the Steerloom app')
  for (const item of packages) {
    expect(text).toContain(`- ${item.name} ${item.version} (${item.license})`)
    expect(text).toContain(item.text)
  }
})

it('adds a notice file when a library has one', () => {
  const fake = mkdtempSync(join(tmpdir(), 'steerloom-notices-'))
  try {
    writeFileSync(
      join(fake, 'package.json'),
      JSON.stringify({
        name: 'fictional',
        version: '1.2.3',
        license: 'Apache-2.0',
      }),
    )
    writeFileSync(join(fake, 'LICENSE.md'), 'Apache License, Version 2.0')
    writeFileSync(join(fake, 'NOTICE'), 'Fictional, by its authors.')
    expect(describePackage(fake).text).toBe(
      'Apache License, Version 2.0\n\nFictional, by its authors.',
    )
  } finally {
    rmSync(fake, { recursive: true, force: true })
  }
})

it('refuses to build with a licence nobody has reviewed, or with no text', () => {
  const fake = mkdtempSync(join(tmpdir(), 'steerloom-notices-'))
  try {
    const manifest = (license?: string) =>
      writeFileSync(
        join(fake, 'package.json'),
        JSON.stringify({ name: 'fictional', version: '1.0.0', license }),
      )
    manifest('GPL-3.0-only')
    writeFileSync(join(fake, 'LICENSE'), 'GNU GENERAL PUBLIC LICENSE')
    expect(() => describePackage(fake)).toThrow(
      /not one Steerloom has reviewed/,
    )
    manifest()
    expect(() => describePackage(fake)).toThrow(/none stated/)
    manifest('MIT')
    rmSync(join(fake, 'LICENSE'))
    expect(() => describePackage(fake)).toThrow(/no licence file/)
  } finally {
    rmSync(fake, { recursive: true, force: true })
  }
})

it('lists what a build put in, and only that', () => {
  const out = mkdtempSync(join(tmpdir(), 'steerloom-notices-'))
  try {
    mkdirSync(out, { recursive: true })
    const plugin = thirdPartyLicensesPlugin({
      where: 'the Steerloom app',
      root,
      also: ['tailwindcss'],
    })
    plugin.generateBundle(undefined, {
      'assets/index.js': {
        type: 'chunk',
        modules: {
          [join(modules, 'react', 'index.js')]: { renderedLength: 120 },
          // Imported, and nothing of it kept: not in the output.
          [join(modules, 'recharts', 'es6', 'index.js')]: {
            renderedLength: 0,
          },
          [join(root, 'src', 'main.tsx')]: { renderedLength: 900 },
        },
      },
      'assets/index.css': { type: 'asset' },
    })
    plugin.writeBundle({ dir: out })
    const text = readFileSync(join(out, THIRD_PARTY_FILE), 'utf8')
    expect(text.match(/^- .+$/gm)).toEqual([
      expect.stringMatching(/^- react \S+ \(MIT\)$/),
      expect.stringMatching(/^- tailwindcss \S+ \(MIT\)$/),
    ])
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
})

it('finds no unreviewed licence among the libraries the app can bundle', () => {
  const lock = JSON.parse(
    readFileSync(join(root, 'package-lock.json'), 'utf8'),
  ) as {
    packages: Record<string, { dev?: boolean; license?: string }>
  }
  const shipped = Object.entries(lock.packages).filter(
    ([path, entry]) =>
      path &&
      !entry.dev &&
      // The fonts have their own licence and their own file.
      !/node_modules\/@fontsource(?:-variable)?\//.test(path),
  )
  expect(shipped.length).toBeGreaterThan(10)
  const unreviewed = shipped
    .filter(([, entry]) => !coveredLicense(entry.license ?? ''))
    .map(([path, entry]) => `${path}: ${entry.license ?? 'none stated'}`)
  expect(unreviewed).toEqual([])
})
