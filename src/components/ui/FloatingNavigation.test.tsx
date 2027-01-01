import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { FloatingNavigation } from './FloatingNavigation'

afterEach(cleanup)

const bar = (given: Partial<Parameters<typeof FloatingNavigation>[0]> = {}) =>
  render(
    <FloatingNavigation
      view="home"
      hasDashboard={false}
      hostedWorkspace={false}
      theme="light"
      onOpenWorkspace={vi.fn()}
      onOpenDashboard={vi.fn()}
      onThemeToggle={vi.fn()}
      onSignOut={vi.fn()}
      {...given}
    />,
  )
const tabs = () => {
  const nav = screen.queryByRole('navigation')
  return (
    nav &&
    [...nav.children].map(
      (tab) => within(nav).getByText(tab.textContent!).textContent,
    )
  )
}

it('shows tabs once there are two places to go', () => {
  const one = bar()
  expect(tabs()).toBeNull()
  expect(
    screen.getByRole('button', { name: 'Steerloom workspace home' }),
  ).toBeVisible()
  one.unmount()
  const two = bar({ hasDashboard: true })
  expect(tabs()).toEqual(['Workspace', 'Dashboard'])
  two.unmount()
  bar({ hostedWorkspace: true })
  expect(tabs()).toEqual(['All workspaces', 'Workspace'])
})

it('names a workspace that has a name of its own', () => {
  const { container } = bar()
  expect(container.querySelector('.floating-navigation__team')).toBeNull()
  bar({ workspaceName: 'Product delivery' })
  expect(screen.getByText('Product delivery')).toBeVisible()
})

it('offers to sign out only where there is something to sign out of', () => {
  const usual = bar()
  expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible()
  expect(screen.getByRole('banner')).not.toHaveAttribute('data-plain')
  usual.unmount()
  bar({ onSignOut: undefined, plain: true })
  expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull()
  expect(screen.getByRole('banner')).toHaveAttribute('data-plain')
})
