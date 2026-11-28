import { describe, expect, it } from 'vitest'
import { flaggedFieldId, isFlagged, openBlockers } from './blockers'

const open = { statusCategory: { key: 'indeterminate' } }
const done = { statusCategory: { key: 'done' } }
const blocks = { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' }

describe('flaggedFieldId', () => {
  it('finds the Flagged field by name', () => {
    expect(
      flaggedFieldId([
        { id: 'customfield_10020', name: 'Sprint' },
        { id: 'customfield_10021', name: 'Flagged' },
      ]),
    ).toBe('customfield_10021')
    expect(flaggedFieldId([{ id: 'customfield_1', name: 'Team' }])).toBe(
      undefined,
    )
  })
})

describe('isFlagged', () => {
  it('counts a non-empty Flagged value only', () => {
    expect(isFlagged([{ value: 'Impediment' }])).toBe(true)
    expect(isFlagged([])).toBe(false)
    expect(isFlagged(null)).toBe(false)
    expect(isFlagged(undefined)).toBe(false)
  })
})

describe('openBlockers', () => {
  it('reads each link from the item’s own side', () => {
    expect(
      openBlockers([
        // This item is blocked by OPS-4.
        {
          type: blocks,
          inwardIssue: { key: 'OPS-4', fields: { status: open } },
        },
        // This item blocks FLOW-9: FLOW-9 waits, not this item.
        {
          type: blocks,
          outwardIssue: { key: 'FLOW-9', fields: { status: open } },
        },
      ]),
    ).toEqual(['OPS-4'])
  })

  it('counts "depends on" links and ignores other relations', () => {
    expect(
      openBlockers([
        {
          type: {
            name: 'Dependency',
            inward: 'is a dependency of',
            outward: 'depends on',
          },
          outwardIssue: { key: 'API-2', fields: { status: open } },
        },
        {
          type: {
            name: 'Relates',
            inward: 'relates to',
            outward: 'relates to',
          },
          outwardIssue: { key: 'FLOW-3', fields: { status: open } },
        },
      ]),
    ).toEqual(['API-2'])
  })

  it('leaves out blockers that are done or whose status is unknown', () => {
    expect(
      openBlockers([
        {
          type: blocks,
          inwardIssue: { key: 'OPS-1', fields: { status: done } },
        },
        { type: blocks, inwardIssue: { key: 'OPS-2' } },
        {
          type: blocks,
          inwardIssue: { key: 'OPS-3', fields: { status: open } },
        },
        {
          type: blocks,
          inwardIssue: { key: 'OPS-3', fields: { status: open } },
        },
      ]),
    ).toEqual(['OPS-3'])
    expect(openBlockers(undefined)).toEqual([])
  })
})
