import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import {
  forgetLocalPolicy,
  readLocalPolicy,
} from '../../lib/workspace/local-policy'
import { PolicyNote } from './PolicyNote'

afterEach(() => {
  cleanup()
  forgetLocalPolicy()
  vi.unstubAllGlobals()
  document.head.querySelector('meta[name="steerloom-mode"]')?.remove()
})

it('lists each rule the organisation set, read-only', () => {
  render(
    <PolicyNote
      policy={{
        managed: true,
        rules: [
          'Steerloom AI only on: ai.company.example',
          'No check for a newer version',
        ],
      }}
    />,
  )
  const card = screen.getByRole('heading', {
    name: 'Managed by your organisation',
  }).parentElement!.parentElement!.parentElement!
  expect(within(card).getByText('Read-only')).toBeInTheDocument()
  expect(
    within(card)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual([
    'Steerloom AI only on: ai.company.example',
    'No check for a newer version',
  ])
  // Nothing to press: the rules cannot be changed in the app.
  expect(within(card).queryByRole('button')).toBeNull()
  expect(within(card).queryByRole('textbox')).toBeNull()
})

it('says why a policy file could not be used', () => {
  render(
    <PolicyNote
      policy={{
        managed: true,
        aiOff: true,
        problem: 'Steerloom could not understand it: it is not valid JSON.',
        rules: ['Steerloom AI is off'],
      }}
    />,
  )
  expect(screen.getByRole('status')).toHaveTextContent(
    'The policy file could not be used. Steerloom could not understand it: it is not valid JSON.',
  )
})

it('shows nothing when nothing is managed', () => {
  const { container, rerender } = render(<PolicyNote policy={null} />)
  expect(container).toBeEmptyDOMElement()
  rerender(<PolicyNote policy={{ managed: false }} />)
  expect(container).toBeEmptyDOMElement()
  rerender(<PolicyNote policy={{ managed: true, rules: [] }} />)
  expect(container).toBeEmptyDOMElement()
})

it('asks this computer’s Steerloom once, and never the hosted site', async () => {
  const fetched = vi.fn(async () =>
    Response.json({
      managed: true,
      aiOff: true,
      rules: ['Steerloom AI is off'],
    }),
  )
  vi.stubGlobal('fetch', fetched)
  expect(await readLocalPolicy()).toMatchObject({ aiOff: true })
  await readLocalPolicy()
  expect(fetched).toHaveBeenCalledExactlyOnceWith('/api/local/policy', {
    headers: { Accept: 'application/json' },
  })
  // No policy file, the development server (no such route), or offline.
  for (const answer of [
    async () => Response.json({ managed: false }),
    async () => new Response('Not found', { status: 404 }),
    async () => Promise.reject(new TypeError('offline')),
  ]) {
    forgetLocalPolicy()
    vi.stubGlobal('fetch', vi.fn(answer))
    expect(await readLocalPolicy()).toBeNull()
  }
  forgetLocalPolicy()
  const meta = document.createElement('meta')
  meta.name = 'steerloom-mode'
  meta.content = 'hosted'
  document.head.append(meta)
  const never = vi.fn()
  vi.stubGlobal('fetch', never)
  expect(await readLocalPolicy()).toBeNull()
  expect(never).not.toHaveBeenCalled()
})
