// @vitest-environment node
import { expect, it } from 'vitest'
import * as notices from './install-command'

it('answers an old install command with one line and installs nothing', () => {
  // Nothing else is left in this file: no script that downloads or installs.
  expect(Object.keys(notices).sort()).toEqual([
    'EXPIRED_POWERSHELL_SCRIPT',
    'EXPIRED_SHELL_SCRIPT',
  ])
  const message =
    'This Steerloom install command has expired. Copy the new one from the Steerloom page.'
  expect(notices.EXPIRED_SHELL_SCRIPT.split('\n')).toEqual([
    '#!/bin/sh',
    `echo '${message}' >&2`,
    'exit 1',
    '',
  ])
  expect(notices.EXPIRED_POWERSHELL_SCRIPT).toBe(
    `Write-Host '${message}' -ForegroundColor Red\n`,
  )
  for (const text of Object.values(notices))
    expect(text).not.toMatch(/https?:|curl|wget|iwr|irm|Invoke-|tar |npm /i)
})
