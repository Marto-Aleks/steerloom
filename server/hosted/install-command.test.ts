// @vitest-environment node
import { execFile, execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { expect, it } from 'vitest'
import { installPowerShellScript, installScript } from './install-command'
import { installCommands } from '../../src/lib/workspace/install-commands'

it('gives one command per system that installs from the GitHub releases', () => {
  const { command, windowsCommand } = installCommands()
  // Reads the Mac's proxy setting first; Terminal does not follow it.
  expect(command).toMatch(
    /^curl -fsSL \$\(scutil --proxy .+\) "https:\/\/github\.com\/Marto-Aleks\/steerloom\/releases\/latest\/download\/install\.sh" \| sh$/,
  )
  // PowerShell follows the Windows proxy settings by itself.
  expect(windowsCommand).toBe(
    'irm "https://github.com/Marto-Aleks/steerloom/releases/latest/download/install.ps1" | iex',
  )
  const file = join(mkdtempSync(join(tmpdir(), 'steerloom-command-')), 'c.sh')
  writeFileSync(file, command)
  expect(() => execFileSync('sh', ['-n', file])).not.toThrow()
})

it('builds a syntactically valid shell installer with the archive address', () => {
  const script = installScript(
    'https://steerloom.example/api/hosted/download/local?t=1.abc',
  )
  expect(script).toContain(
    "ARCHIVE_URL='https://steerloom.example/api/hosted/download/local?t=1.abc'",
  )
  expect(script.trimEnd().endsWith('main "$@"')).toBe(true)
  const file = join(mkdtempSync(join(tmpdir(), 'steerloom-install-')), 'i.sh')
  writeFileSync(file, script)
  expect(() => execFileSync('sh', ['-n', file])).not.toThrow()
  expect(() => installScript("https://x.example/'; rm -rf ~")).toThrow()
})

it("installs the prebuilt app without npm and keeps the person's data", () => {
  const script = installScript('https://steerloom.example/x?t=1.abc')
  expect(script).not.toMatch(/^\s*npm /m)
  expect(script).toContain('.flowlens|.env.local) ;;')
  expect(script).toContain('"$APP/server.mjs" --open')
  expect(script).toContain('Applications/Steerloom.app')
  expect(script).toContain('steerloom.desktop')
  const windows = installPowerShellScript('https://steerloom.example/x?t=1.abc')
  expect(windows).not.toContain('npm.cmd')
  expect(windows).toContain(
    "$_.Name -ne '.flowlens' -and $_.Name -ne '.env.local'",
  )
  expect(windows).toContain('Steerloom.lnk')
})

const hasPwsh =
  spawnSync('pwsh', ['-NoProfile', '-Command', 'exit 0']).status === 0

it('builds a PowerShell installer with the archive address', () => {
  const script = installPowerShellScript(
    'https://steerloom.example/api/hosted/download/local?t=1.abc',
  )
  expect(script).toContain(
    "$SteerloomArchiveUrl = 'https://steerloom.example/api/hosted/download/local?t=1.abc'",
  )
  expect(script.trimEnd().endsWith('Install-Steerloom')).toBe(true)
  // Windows PowerShell 5.1 reads irm output reliably only as plain ASCII.
  expect([...script].every((c) => c === '\n' || (c >= ' ' && c <= '~'))).toBe(
    true,
  )
  // iex runs in the person's own window; exit would close it.
  expect(script).not.toMatch(/^\s*exit\b/m)
  for (const bad of [
    "https://x.example/'; Remove-Item -Recurse ~",
    'https://x.example/a b',
    'https://x.example/$(calc)',
    'https://x.example/\u2019',
    'file:///C:/x',
  ])
    expect(() => installPowerShellScript(bad)).toThrow()
})

it('starts Steerloom on Windows from node.exe itself, with no script host or command prompt', () => {
  const script = installPowerShellScript('https://steerloom.example/x.tar.gz')
  expect(script).toContain('$link.TargetPath = $nodeExe')
  expect(script).toContain("' --open --detach'")
  expect(script).toContain(
    'Start-Process -FilePath $nodeExe -ArgumentList $launchArgs',
  )
  // Earlier launchers are removed, and nothing starts wscript or cmd.
  expect(script).toContain(
    "Remove-Item -LiteralPath (Join-Path $dir 'steerloom.vbs')",
  )
  expect(script).not.toMatch(
    /&\s*wscript|Run\s+"cmd \/c|TargetPath = .*wscript/i,
  )
  // Stopping asks this copy to stop itself, with no PowerShell.
  expect(script).toContain("' --stop')")
  expect(script).not.toContain('powershell -NoProfile')
})

it.skipIf(!hasPwsh)('parses the PowerShell installer without errors', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'steerloom-install-')), 'i.ps1')
  writeFileSync(
    file,
    installPowerShellScript('https://steerloom.example/download?t=1.abc'),
  )
  const output = execFileSync('pwsh', [
    '-NoProfile',
    '-Command',
    `$errors = $null; [void][System.Management.Automation.Language.Parser]::ParseFile('${file}', [ref]$null, [ref]$errors); $errors.Count`,
  ]).toString()
  expect(output.trim()).toBe('0')
})

it.skipIf(process.platform === 'win32')(
  'installs a release only when its download matches the checksum',
  async () => {
    const work = mkdtempSync(join(tmpdir(), 'steerloom-release-'))
    try {
      // A fictional package, as the release build makes it.
      const source = join(work, 'source', 'steerloom-local')
      mkdirSync(join(source, 'dist', 'icons'), { recursive: true })
      writeFileSync(join(source, 'server.mjs'), '// fictional')
      writeFileSync(join(source, 'dist', 'index.html'), '<!doctype html>')
      execFileSync('tar', [
        '-czf',
        join(work, 'package.tar.gz'),
        '-C',
        join(work, 'source'),
        'steerloom-local',
      ])
      const archive = readFileSync(join(work, 'package.tar.gz'))
      const sha256 = createHash('sha256').update(archive).digest('hex')
      const server = createServer((_request, response) => response.end(archive))
      await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
      const port = (server.address() as { port: number }).port
      const url = `http://127.0.0.1:${port}/steerloom-local.tar.gz`
      const run = (script: string, dir: string) => {
        const file = join(work, 'install.sh')
        writeFileSync(file, script)
        return promisify(execFile)('sh', [file], {
          env: {
            PATH: process.env.PATH,
            HOME: join(work, 'home'),
            STEERLOOM_DIR: dir,
            STEERLOOM_NO_START: '1',
            HTTPS_PROXY: 'http://127.0.0.1:9',
            NO_PROXY: '127.0.0.1',
          },
        }).then(
          () => 0,
          (caught: { code?: number; stderr?: string }) => {
            expect(caught.stderr).toContain('does not match this release')
            return caught.code ?? 1
          },
        )
      }
      try {
        const wrong = join(work, 'wrong')
        expect(await run(installScript(url, 'f'.repeat(64)), wrong)).not.toBe(0)
        expect(existsSync(join(wrong, 'steerloom-local', 'server.mjs'))).toBe(
          false,
        )
        const right = join(work, 'right')
        expect(await run(installScript(url, sha256), right)).toBe(0)
        expect(
          readFileSync(join(right, 'steerloom-local', 'server.mjs'), 'utf8'),
        ).toBe('// fictional')
      } finally {
        server.close()
      }
      expect(() => installScript(url, 'not-a-checksum')).toThrow()
    } finally {
      rmSync(work, { recursive: true, force: true })
    }
  },
  60_000,
)
