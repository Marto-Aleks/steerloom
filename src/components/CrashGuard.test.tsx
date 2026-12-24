import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { CrashGuard } from './CrashGuard'

afterEach(cleanup)

function Broken(): never {
  throw new Error('Cannot read properties of undefined (reading "name")')
}

it('shows what happened and a way back instead of a blank page', () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
  render(
    <CrashGuard>
      <Broken />
    </CrashGuard>,
  )
  quiet.mockRestore()
  expect(
    screen.getByRole('heading', { name: 'This screen couldn’t open' }),
  ).toBeVisible()
  expect(
    screen.getByRole('button', { name: 'Back to your workspace' }),
  ).toBeVisible()
  expect(screen.getByText(/reading "name"/)).toBeInTheDocument()
})

it('replaces only the part that failed', () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
  render(
    <main>
      <h1>Briefing</h1>
      <CrashGuard part="The charts">
        <Broken />
      </CrashGuard>
      <p>What to raise today</p>
    </main>,
  )
  quiet.mockRestore()
  expect(screen.getByRole('alert')).toHaveTextContent(
    'The charts couldn’t open',
  )
  expect(screen.getByRole('heading', { name: 'Briefing' })).toBeVisible()
  expect(screen.getByText('What to raise today')).toBeVisible()
})
