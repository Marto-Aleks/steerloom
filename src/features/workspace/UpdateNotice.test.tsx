import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { typedCommand } from '../../test/typed-command'
import { UpdateNotice } from './UpdateNotice'

HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute('open', '')
}
HTMLDialogElement.prototype.close = function () {
  this.removeAttribute('open')
}

const answer = (value: unknown, command: unknown = COMMAND) =>
  vi.fn((url: string) =>
    Promise.resolve({
      ok: command !== 'failed' || !url.includes('update-command'),
      json: () =>
        Promise.resolve(url.includes('update-command') ? command : value),
    }),
  )
const COMMAND = {
  command:
    'steerloom stop; npm install -g --ignore-scripts steerloom@latest; steerloom',
  windowsCommand:
    'steerloom stop; npm install -g --ignore-scripts steerloom@latest; steerloom',
}

beforeEach(() => localStorage.clear())
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  document.head.querySelector('meta[name="steerloom-mode"]')?.remove()
})

const newer = {
  current: '2026.10.27',
  available: true,
  latest: '2026.11.3',
  notes: ['Faster boards'],
  updateUrl: 'https://github.example.invalid/steerloom/releases/latest',
}

it('shows the pill and a sheet with what is new and the command to copy', async () => {
  vi.stubGlobal('fetch', answer(newer))
  render(<UpdateNotice />)
  fireEvent.click(
    await screen.findByRole('button', { name: /Update available/ }),
  )
  expect(screen.getByRole('dialog')).toHaveTextContent('Faster boards')
  expect(screen.getByRole('dialog')).toHaveTextContent('You have 2026.10.27')
  expect(screen.getByRole('dialog')).toHaveTextContent(
    'Your boards, dashboards and settings are kept.',
  )
  expect(screen.getByText('Update with a command')).toBeInTheDocument()
  expect(
    await screen.findByText(typedCommand(COMMAND.command)),
  ).toBeInTheDocument()
  const write = vi.fn().mockResolvedValue(undefined)
  Object.assign(navigator, { clipboard: { writeText: write } })
  fireEvent.click(
    screen.getByRole('button', { name: 'Copy the update command' }),
  )
  expect(write).toHaveBeenCalledWith(COMMAND.command)
  expect(
    await screen.findByRole('button', { name: 'Copied' }),
  ).toBeInTheDocument()
})

it('falls back to the site when the command cannot be fetched', async () => {
  vi.stubGlobal('fetch', answer(newer, 'failed'))
  render(<UpdateNotice />)
  fireEvent.click(
    await screen.findByRole('button', { name: /Update available/ }),
  )
  expect(
    await screen.findByRole('link', { name: 'its release page' }),
  ).toHaveAttribute('href', newer.updateUrl)
})

it('never updates by itself: it only reads, and nothing in the sheet starts an update', async () => {
  const calls: Array<{ url: string; method: string }> = []
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? 'GET' })
      return Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve(url.includes('update-command') ? COMMAND : newer),
      })
    }),
  )
  render(<UpdateNotice />)
  fireEvent.click(
    await screen.findByRole('button', { name: /Update available/ }),
  )
  expect(
    await screen.findByText(typedCommand(COMMAND.command)),
  ).toBeInTheDocument()
  // The sheet offers to copy the command, to wait, or to close. No more.
  expect(
    screen
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label') ?? button.textContent)
      .sort(),
  ).toEqual([
    'Close dialog',
    'Copy the update command',
    'Later',
    'Update available',
  ])
  const write = vi.fn().mockResolvedValue(undefined)
  Object.assign(navigator, { clipboard: { writeText: write } })
  fireEvent.click(
    screen.getByRole('button', { name: 'Copy the update command' }),
  )
  await screen.findByRole('button', { name: 'Copied' })
  // Two addresses, both read-only, both on this computer.
  expect(calls.map((call) => call.method)).toEqual(['GET', 'GET'])
  expect(calls.map((call) => call.url).sort()).toEqual([
    '/api/local/update-command',
    '/api/local/update?refresh=1',
  ])
})

it('hides for three days after Later, for that version only', async () => {
  vi.stubGlobal('fetch', answer(newer))
  render(<UpdateNotice />)
  fireEvent.click(
    await screen.findByRole('button', { name: /Update available/ }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Later' }))
  expect(screen.queryByRole('button', { name: /Update available/ })).toBeNull()
  cleanup()
  render(<UpdateNotice />)
  await Promise.resolve()
  expect(screen.queryByRole('button', { name: /Update available/ })).toBeNull()
  cleanup()
  vi.stubGlobal('fetch', answer({ ...newer, latest: '2026.11.9' }))
  render(<UpdateNotice />)
  expect(
    await screen.findByRole('button', { name: /Update available/ }),
  ).toBeInTheDocument()
})

it('shows nothing when current, and never asks on the hosted site', async () => {
  const current = answer({ ...newer, available: false, latest: undefined })
  vi.stubGlobal('fetch', current)
  render(<UpdateNotice />)
  await Promise.resolve()
  expect(screen.queryByRole('button')).toBeNull()
  cleanup()
  const meta = document.createElement('meta')
  meta.name = 'steerloom-mode'
  meta.content = 'hosted'
  document.head.append(meta)
  const hostedFetch = answer(newer)
  vi.stubGlobal('fetch', hostedFetch)
  render(<UpdateNotice />)
  expect(hostedFetch).not.toHaveBeenCalled()
})
