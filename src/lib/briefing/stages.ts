import type { AnalysisFilters, FlowBoardSnapshot } from '../../types'

/**
 * The board no longer has a stage the dashboard measures, or none was ever
 * chosen: its figures would mean something else, so the stages are checked
 * by the person first.
 */
export function stagesChanged(
  { board }: Pick<FlowBoardSnapshot, 'board'>,
  { selectedColumnIds }: Pick<AnalysisFilters, 'selectedColumnIds'>,
): boolean {
  const columns = new Set(board.columns.map((column) => column.id))
  return (
    selectedColumnIds.length === 0 ||
    selectedColumnIds.some((id) => !columns.has(id))
  )
}
