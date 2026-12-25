import { expect, it } from 'vitest'
import { stagesChanged } from '../briefing/stages'
import { teamCard } from '../briefing/team-card'
import { madeUpBoard, madeUpCode, madeUpDashboards } from './made-up-teams'

const NOW = new Date('2026-12-28T09:00:00.000Z')

it('has three teams, each with a board that fits what is saved', () => {
  const teams = madeUpDashboards()
  expect(teams.map(({ id, name }) => [id, name])).toEqual([
    ['demo:demo-product', 'Product delivery · Demo'],
    ['demo:demo-scrum', 'Shop team · Demo'],
    ['demo:demo-calm', 'Platform · Demo'],
  ])
  for (const { provider, connectionId, boardId, filters } of teams) {
    expect([provider, connectionId]).toEqual(['demo', 'demo'])
    const board = madeUpBoard(boardId, NOW)
    expect(board.board.id).toBe(boardId)
    expect(board.source.kind).toBe('demo')
    expect(board.loadedAt).toBe(NOW.toISOString())
    expect(stagesChanged(board, filters)).toBe(false)
  }
})

it('shows a team in trouble, a sprint that may not land and a calm one', () => {
  expect(
    madeUpDashboards().map(({ boardId, filters }) => {
      const board = madeUpBoard(boardId, NOW)
      return teamCard(board, filters, madeUpCode(board)).standing
    }),
  ).toEqual(['risk', 'risk', 'track'])
})

it('has code for two teams and none for the third', () => {
  expect(
    madeUpDashboards().map(
      ({ boardId }) =>
        (madeUpCode(madeUpBoard(boardId, NOW))?.pullRequests.length ?? 0) > 0,
    ),
  ).toEqual([true, true, false])
})

it('still opens a made-up dashboard saved by an earlier version', () => {
  const board = madeUpBoard('demo-platform', NOW)
  expect(board.board.id).toBe('demo-platform')
  expect(madeUpCode(board)?.pullRequests.length).toBeGreaterThan(0)
})
