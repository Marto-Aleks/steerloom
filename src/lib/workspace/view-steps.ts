/*
 * The workspace's views in the browser's history, so Back goes from a
 * briefing to the workspace instead of leaving Steerloom. The address stays
 * as it is: only the view and the dashboard's id are kept, no board data.
 */

export type View = 'home' | 'setup' | 'report'

export interface ViewStep {
  view: View
  /** The dashboard a setup or a briefing belongs to. */
  dashboard?: string
}

const HOME: ViewStep = { view: 'home' }

/** The step a history entry stands for; anything else counts as the home view. */
export function readStep(state: unknown): ViewStep {
  const step = (state as { steerloom?: unknown } | null)?.steerloom as
    | Partial<ViewStep>
    | undefined
  return (step?.view === 'setup' || step?.view === 'report') &&
    typeof step.dashboard === 'string'
    ? { view: step.view, dashboard: step.dashboard }
    : HOME
}

/** Adds a step, or replaces the current one; the same step is never added twice. */
export function recordStep(step: ViewStep, replace = false) {
  const now = readStep(window.history.state)
  if (now.view === step.view && now.dashboard === step.dashboard) return
  const state = { steerloom: step }
  if (replace) window.history.replaceState(state, '')
  else window.history.pushState(state, '')
}

/** The address asks for one more account on this computer. */
export const accountAsked = () => {
  const params = new URLSearchParams(window.location.search)
  return params.get('page') === 'signup' && params.get('hosted') !== '1'
}
