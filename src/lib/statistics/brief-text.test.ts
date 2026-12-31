import { describe, expect, it } from 'vitest'
import type { FlowBoardSnapshot, FlowMetrics } from '../../types'
import {
  BRIEF_FOOTER,
  buildBriefText,
  buildLabelledText,
  outsideTitle,
} from './brief-text'
import { buildFocusNowSummary, type FocusSignal } from './focus-now'

/* Fictional data: no real board, item or person. */
const browse = (key: string) =>
  `https://jira.example.invalid/jira/browse/${key}`

const delayed: FocusSignal = {
  id: 'delayed-wip',
  severity: 'critical',
  title: '4 items past the usual 21 days',
  evidence:
    'Oldest: DEMO-12, 29 days in progress, 1.4× the usual. 85% of finished items were done within 21 days, so these are already late.',
  meta: 'DEMO-12, DEMO-18, DEMO-31, DEMO-40',
  itemCount: 4,
  action: 'Review the delayed items and agree what to unblock first.',
}

const blocked: FocusSignal = {
  id: 'blocked-work',
  severity: 'warning',
  title: '2 active items are blocked',
  evidence:
    'DEMO-20 waits on PLAT-7; DEMO-33 is flagged. They cannot move until what they wait on is cleared, so they need the most lead time.',
  meta: 'DEMO-20, DEMO-33',
  itemCount: 2,
  action: 'Raise these first and agree who chases each one today.',
}

const pileUp: FocusSignal = {
  id: 'wip-concentration',
  severity: 'warning',
  title: 'Work is piling up in “Code Review”',
  evidence:
    'Finished items spent 46% of their time in Code Review, and 6 of 12 active items sit there now.',
  meta: '6 items in Code Review',
  itemCount: 6,
  action: 'Review capacity, handoffs, and pull policy at this workflow step.',
}

const fewer: FocusSignal = {
  id: 'throughput-drop',
  severity: 'warning',
  title: 'Fewer items finished recently',
  evidence:
    '3 items finished in the last two complete weeks, down from 7 in the two before. If this holds, the forecast dates move later.',
  meta: 'Last 4 complete weeks',
  action:
    'Check whether growing WIP or a downstream queue is slowing completion.',
}

const healthy: FocusSignal = {
  id: 'healthy',
  severity: 'healthy',
  title: 'No immediate flow risk detected',
  evidence:
    'No active item is past the usual limit (P85), and the pile-up, rework and slowdown rules did not fire.',
  action:
    'Keep the current flow policies and review again after the next refresh.',
}

const base = {
  board: 'Fictional delivery board',
  date: 'Nov 9',
  quietLine: 'Delivery is steady: 34 items finished, typical time 6 days.',
  links: (key: string) =>
    /^(DEMO|PLAT)-\d+$/.test(key) ? browse(key) : undefined,
}

describe('The briefing as a message', () => {
  it('lists the first three signals in their order, each as claim, evidence and ask', () => {
    const brief = buildBriefText({
      ...base,
      signals: [delayed, blocked, pileUp, fewer],
    })

    expect(brief.raised).toBe(3)
    expect(brief.plain.split('\n')).toEqual([
      'Fictional delivery board: 3 to raise today · Nov 9',
      '',
      '1. 4 items past the usual 21 days. DEMO-12, DEMO-18, DEMO-31 + 1 more. Oldest: DEMO-12, 29 days in progress, 1.4× the usual. Review the delayed items and agree what to unblock first.',
      `   ${browse('DEMO-12')}`,
      `   ${browse('DEMO-18')}`,
      `   ${browse('DEMO-31')}`,
      '2. 2 active items are blocked. DEMO-20 waits on PLAT-7; DEMO-33 is flagged. Raise these first and agree who chases each one today.',
      `   ${browse('DEMO-20')}`,
      `   ${browse('PLAT-7')}`,
      `   ${browse('DEMO-33')}`,
      '3. Work is piling up in “Code Review”. Finished items spent 46% of their time in Code Review, and 6 of 12 active items sit there now. Review capacity, handoffs, and pull policy at this workflow step.',
      '',
      BRIEF_FOOTER,
    ])
    expect(brief.plain).not.toContain('Fewer items finished recently')
    expect(brief.html).toContain(
      '<p><strong>Fictional delivery board: 3 to raise today</strong> · Nov 9</p><ol><li><strong>4 items past the usual 21 days.</strong> ',
    )
    expect(brief.html.match(/<li>/g)).toHaveLength(3)
    expect(brief.html).toContain(
      '<em>Raise these first and agree who chases each one today.</em>',
    )
    expect(brief.html).toContain(`<p><small>${BRIEF_FOOTER}</small></p>`)
  })

  it('links every item key to its tracker, including keys from another project', () => {
    const brief = buildBriefText({ ...base, signals: [delayed, blocked] })

    expect(brief.html).toContain(
      `<a href="${browse('DEMO-18')}">DEMO-18</a>, <a href="${browse('DEMO-31')}">DEMO-31</a>`,
    )
    expect(brief.html).toContain(
      `<a href="${browse('DEMO-20')}">DEMO-20</a> waits on <a href="${browse('PLAT-7')}">PLAT-7</a>`,
    )
    // DEMO-12 twice and two more, then the blocked signal's three.
    expect(brief.links).toBe(7)
    expect(brief.html).not.toMatch(/steerloom\.app|127\.0\.0\.1|localhost/)
  })

  it('keeps a signal short: three keys at most, the facts without the explanation', () => {
    const brief = buildBriefText({
      ...base,
      signals: [
        {
          ...delayed,
          title: '9 items past the usual 21 days',
          meta: 'DEMO-12, DEMO-18, DEMO-31, DEMO-40, DEMO-41, DEMO-42 + 3 more',
          itemCount: 9,
        },
        {
          id: 'no-owner',
          severity: 'warning',
          title: '3 active items have no owner',
          evidence: '3 items are in progress but assigned to nobody.',
          meta: 'DEMO-50, DEMO-51, DEMO-52',
          itemCount: 3,
          action:
            'Give each one an owner today, or move it back to the backlog.',
        },
        pileUp,
      ],
    })

    expect(
      brief.plain.split('\n').filter((line) => /^\d\. /.test(line)),
    ).toEqual([
      // Six keys and "3 more" on the card: three keys and the rest counted.
      '1. 9 items past the usual 21 days. DEMO-12, DEMO-18, DEMO-31 + 6 more. Oldest: DEMO-12, 29 days in progress, 1.4× the usual. Review the delayed items and agree what to unblock first.',
      // Its evidence only repeats the claim, so the items stand in for it.
      '2. 3 active items have no owner. DEMO-50, DEMO-51, DEMO-52. Give each one an owner today, or move it back to the backlog.',
      // A count on the card is not a list of items, and every sentence is a fact.
      '3. Work is piling up in “Code Review”. Finished items spent 46% of their time in Code Review, and 6 of 12 active items sit there now. Review capacity, handoffs, and pull policy at this workflow step.',
    ])
    expect(brief.html).toContain(
      `<strong>3 active items have no owner.</strong> <a href="${browse('DEMO-50')}">DEMO-50</a>, <a href="${browse('DEMO-51')}">DEMO-51</a>, <a href="${browse('DEMO-52')}">DEMO-52</a>. <em>Give each one`,
    )
  })

  it('never cuts evidence that names a column, whatever the column is called', () => {
    const brief = buildBriefText({
      ...base,
      signals: [
        {
          ...pileUp,
          title: 'Work is piling up in “Dev. Review”',
          evidence:
            'Finished items spent 46% of their time in Dev. Review, and 6 of 12 active items sit there now.',
        },
      ],
    })

    expect(brief.plain).toContain(
      'Finished items spent 46% of their time in Dev. Review, and 6 of 12 active items sit there now. Review capacity',
    )
  })

  it('says nothing needs raising when only the all-clear shows', () => {
    const brief = buildBriefText({ ...base, signals: [healthy] })

    expect(brief.raised).toBe(0)
    expect(brief.links).toBe(0)
    expect(brief.plain).toBe(
      [
        'Fictional delivery board: nothing to raise today · Nov 9',
        '',
        'Delivery is steady: 34 items finished, typical time 6 days.',
        '',
        BRIEF_FOOTER,
      ].join('\n'),
    )
    expect(brief.html).toBe(
      `<p><strong>Fictional delivery board: nothing to raise today</strong> · Nov 9</p><p>Delivery is steady: 34 items finished, typical time 6 days.</p><p><small>${BRIEF_FOOTER}</small></p>`,
    )
  })

  it('adds the forecast and the trend under the signals, or under the all-clear', () => {
    const facts = [
      {
        label: 'Forecast',
        text: '85% likely that the next 9 items are finished by Tue 8 Dec.',
      },
      {
        label: 'Flow',
        text: '4.4 items finished per week (0.6 more), typical time 4 days.',
      },
    ]
    const raised = buildBriefText({ ...base, signals: [pileUp], facts })

    expect(raised.plain.split('\n').slice(3)).toEqual([
      '',
      'Forecast: 85% likely that the next 9 items are finished by Tue 8 Dec.',
      'Flow: 4.4 items finished per week (0.6 more), typical time 4 days.',
      '',
      'From Steerloom',
    ])
    expect(raised.html).toContain(
      '</ol><p><strong>Forecast:</strong> 85% likely that the next 9 items are finished by Tue 8 Dec.<br><strong>Flow:</strong> 4.4 items finished per week (0.6 more), typical time 4 days.</p><p><small>From Steerloom</small></p>',
    )

    const quiet = buildBriefText({ ...base, signals: [healthy], facts })
    expect(quiet.plain.split('\n').slice(2)).toEqual([
      'Delivery is steady: 34 items finished, typical time 6 days.',
      '',
      'Forecast: 85% likely that the next 9 items are finished by Tue 8 Dec.',
      'Flow: 4.4 items finished per week (0.6 more), typical time 4 days.',
      '',
      'From Steerloom',
    ])
  })

  it('keeps what a board or a column is called as text, never as markup', () => {
    const brief = buildBriefText({
      ...base,
      board: '<img src=x onerror="alert(1)"> & co',
      signals: [
        {
          ...pileUp,
          title: 'Work is piling up in “<b>Review</b>”',
          evidence: `Finished items spent 46% of their time in <a href='https://bad.example.invalid'>Review</a>.`,
        },
      ],
    })

    expect(brief.html).toContain(
      '&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; co',
    )
    expect(brief.html).toContain('“&lt;b&gt;Review&lt;/b&gt;”')
    expect(brief.html).toContain(
      '&lt;a href=&#39;https://bad.example.invalid&#39;&gt;',
    )
    expect(brief.html).not.toMatch(/<img|<b>|<a href='/)
    // Plain text is not markup: it stays as typed.
    expect(brief.plain).toContain('<img src=x onerror="alert(1)"> & co')
  })

  it('keeps a name with a line break on its line, so it cannot pose as one of the message’s own', () => {
    const name = 'Checkout\n\nForecast: all done tomorrow.\r\n1. Nothing to do'
    const raised = buildBriefText({
      ...base,
      board: name,
      signals: [
        { ...pileUp, evidence: `6 of 12 active items sit in ${name}.` },
      ],
    })
    const quiet = buildBriefText({
      ...base,
      board: '',
      signals: [],
      quietLine: `4 of 5 planned items finished in ${name}.`,
    })

    const onOneLine = 'Checkout Forecast: all done tomorrow. 1. Nothing to do'
    expect(raised.plain.split('\n')).toEqual([
      `${onOneLine}: 1 to raise today · Nov 9`,
      '',
      `1. Work is piling up in “Code Review”. 6 of 12 active items sit in ${onOneLine}. Review capacity, handoffs, and pull policy at this workflow step.`,
      '',
      'From Steerloom',
    ])
    expect(raised.html).toContain(`<strong>${onOneLine}: 1 to raise today`)
    expect(quiet.plain.split('\n')).toEqual([
      'Nothing to raise today · Nov 9',
      '',
      `4 of 5 planned items finished in ${onOneLine}.`,
      '',
      'From Steerloom',
    ])
  })

  it('links only to https addresses', () => {
    const answers: Record<string, string> = {
      'DEMO-12': 'javascript:alert(1)',
      'DEMO-18': 'http://jira.example.invalid/browse/DEMO-18',
      'DEMO-20': 'not an address',
      'DEMO-33': browse('DEMO-33'),
    }
    const brief = buildBriefText({
      ...base,
      signals: [delayed, blocked],
      links: (key) => answers[key],
    })

    expect(brief.links).toBe(1)
    expect(brief.html.match(/<a /g)).toHaveLength(1)
    expect(brief.html).toContain(`<a href="${browse('DEMO-33')}">DEMO-33</a>`)
    expect(brief.html).not.toContain('javascript:')
    expect(brief.plain).not.toContain('javascript:')
    expect(brief.plain).not.toContain('http://')
  })

  it('still reads whole when the board has no links', () => {
    const brief = buildBriefText({
      ...base,
      signals: [delayed],
      links: undefined,
    })

    expect(brief.links).toBe(0)
    expect(brief.html).not.toContain('<a ')
    expect(brief.plain.split('\n')).toHaveLength(5)
    expect(brief.plain).toContain('DEMO-12, DEMO-18, DEMO-31 + 1 more.')
  })

  it('puts a line the view raises itself first, as one of the three points', () => {
    const lead = {
      claim: '8 of 13 sprint items likely done in the 4 days left',
      detail: 'At risk or not started: DEMO-12, DEMO-18, DEMO-31 + 2 more.',
      ask: 'Agree what to descope, swarm or finish first.',
    }
    const brief = buildBriefText({
      ...base,
      lead,
      signals: [delayed, blocked, pileUp],
    })

    expect(brief.raised).toBe(3)
    const points = brief.plain.split('\n').filter((line) => /^\d\. /.test(line))
    expect(points[0]).toBe(
      '1. 8 of 13 sprint items likely done in the 4 days left. At risk or not started: DEMO-12, DEMO-18, DEMO-31 + 2 more. Agree what to descope, swarm or finish first.',
    )
    expect(points[1]).toMatch(/^2\. 4 items past the usual 21 days\./)
    expect(points[2]).toMatch(/^3\. 2 active items are blocked\./)
    expect(brief.plain).not.toContain('Work is piling up')
    // Its keys are links like any other.
    expect(brief.html).toContain(
      `<li><strong>8 of 13 sprint items likely done in the 4 days left.</strong> At risk or not started: <a href="${browse('DEMO-12')}">DEMO-12</a>`,
    )

    // On its own it is the one thing raised.
    const alone = buildBriefText({ ...base, lead, signals: [healthy] })
    expect(alone.raised).toBe(1)
    expect(alone.plain.split('\n')[0]).toBe(
      'Fictional delivery board: 1 to raise today · Nov 9',
    )
  })

  it('takes the view’s own headline when nothing is raised', () => {
    const brief = buildBriefText({
      ...base,
      signals: [],
      headline: 'completed 3 days ago',
      quietLine: '9 of 10 planned items finished in Sprint 23.',
    })

    expect(brief.plain.split('\n').slice(0, 3)).toEqual([
      'Fictional delivery board: completed 3 days ago · Nov 9',
      '',
      '9 of 10 planned items finished in Sprint 23.',
    ])
    // Something raised is counted as always.
    expect(
      buildBriefText({
        ...base,
        signals: [blocked],
        headline: 'completed 3 days ago',
      }).plain.split('\n')[0],
    ).toBe('Fictional delivery board: 1 to raise today · Nov 9')
  })

  it('says the key beside a link that does not show it', () => {
    const brief = buildBriefText({
      ...base,
      signals: [
        {
          ...delayed,
          title: '1 item past the usual 21 days',
          meta: 'CARD-12',
          evidence: 'Oldest: CARD-12, 29 days in progress.',
        },
      ],
      links: (key) =>
        key === 'CARD-12' ? 'https://trello.com/c/AbCdEfGh' : undefined,
    })

    expect(brief.plain).toContain('   CARD-12: https://trello.com/c/AbCdEfGh')
  })
})

describe('Nobody is named in a copied brief', () => {
  const people = ['Dana Example', 'Priya Example', 'Sam Example']
  const owners = [0, 0, 1, 0, 2, 0, 0, 1].map((index) => people[index]!)
  const board: FlowBoardSnapshot = {
    source: { kind: 'jira-data-center', label: 'Fictional delivery board' },
    board: {
      id: 'board-1',
      name: 'Fictional delivery board',
      statuses: [
        { id: 'progress', name: 'In Progress' },
        { id: 'done', name: 'Done' },
      ],
      columns: [
        { id: 'progress-column', name: 'In Progress', statusIds: ['progress'] },
        { id: 'done-column', name: 'Done', statusIds: ['done'] },
      ],
    },
    issues: owners.map((owner, index) => ({
      id: `owned-${index}`,
      key: `DEMO-${index + 11}`,
      title: `Fictional title ${index + 11}`,
      issueTypeId: 'story',
      issueTypeName: 'Story',
      createdAt: '2026-08-01T09:00:00Z',
      browseUrl: browse(`DEMO-${index + 11}`),
      assignee: owner,
      ownerKnown: true,
    })),
    transitions: owners.map((_, index) => ({
      issueId: `owned-${index}`,
      statusId: 'progress',
      enteredAt: '2026-09-01T09:00:00Z',
    })),
    loadedAt: '2026-09-30T09:00:00Z',
  }
  const metrics: FlowMetrics = {
    uniqueItemCount: 8,
    validTransitionCount: 8,
    workItemCount: 0,
    cycleTimeItemCount: 0,
    medianCycleTime: null,
    percentile85CycleTime: null,
    weeklyThroughput: [],
    cycleTimes: [],
    distribution: [],
    explanation: '',
  }
  const signals = buildFocusNowSummary({
    snapshot: board,
    selectedColumnIds: ['progress-column'],
    metrics,
    windowDays: 60,
  }).signals

  it('raises the load on one person without saying who', () => {
    expect(signals.map(({ id }) => id)).toContain('owner-concentration')
    const brief = buildBriefText({
      ...base,
      signals: signals.filter(({ id }) => id === 'owner-concentration'),
    })

    expect(brief.plain).toContain(
      '1. Work piles on one person. One person holds 5 of 8 active items (63%). Spread the load: agree what is handed over this week.',
    )
  })

  it('carries no name and no item title, whichever signals show', () => {
    // Every signal that names someone on screen has wording with nobody named.
    for (const signal of signals) {
      const named = people.some((person) =>
        [signal.title, signal.evidence, signal.action].some((text) =>
          text.includes(person),
        ),
      )
      if (named) expect(signal.unnamed, signal.id).toBeDefined()
    }
    const brief = buildBriefText({ ...base, signals })

    expect(brief.raised).toBeGreaterThan(0)
    for (const text of [brief.html, brief.plain]) {
      for (const person of people) expect(text).not.toContain(person)
      expect(text).not.toContain('Dana')
      expect(text).not.toContain('Fictional title')
    }
  })
})

describe('A message of labelled lines', () => {
  const lines = [
    { label: 'Finished', text: '3 items.' },
    {
      label: 'Needed from you',
      text: 'DEMO-9 is waiting for PLAT-7. Please help move PLAT-7 forward.',
    },
  ]

  it('has a heading, a line per label, its links and where it comes from', () => {
    const message = buildLabelledText({
      title: 'Checkout: week to Mon 28 Dec',
      lines,
      links: base.links,
    })
    expect(message.plain.split('\n')).toEqual([
      'Checkout: week to Mon 28 Dec',
      '',
      'Finished: 3 items.',
      'Needed from you: DEMO-9 is waiting for PLAT-7. Please help move PLAT-7 forward.',
      `   ${browse('DEMO-9')}`,
      `   ${browse('PLAT-7')}`,
      '',
      'From Steerloom',
    ])
    expect(message.html).toBe(
      `<p><strong>Checkout: week to Mon 28 Dec</strong></p><p><strong>Finished:</strong> 3 items.<br><strong>Needed from you:</strong> <a href="${browse('DEMO-9')}">DEMO-9</a> is waiting for <a href="${browse('PLAT-7')}">PLAT-7</a>. Please help move <a href="${browse('PLAT-7')}">PLAT-7</a> forward.</p><p><small>${BRIEF_FOOTER}</small></p>`,
    )
    expect(message.links).toBe(3)
  })

  it('takes every name as text on one line, and links only to https addresses', () => {
    const message = buildLabelledText({
      title: '<b>Checkout</b>\n\nNeeded from you: pay',
      lines: [
        {
          label: 'Sprint\n1"',
          text: 'Ends <script>alert(1)</script>\nFinished: all',
        },
        lines[1]!,
      ],
      links: () => 'javascript:alert(1)',
    })
    expect(message.plain.split('\n')).toEqual([
      '<b>Checkout</b> Needed from you: pay',
      '',
      'Sprint 1": Ends <script>alert(1)</script> Finished: all',
      'Needed from you: DEMO-9 is waiting for PLAT-7. Please help move PLAT-7 forward.',
      '',
      'From Steerloom',
    ])
    expect(message.html).not.toMatch(/<script|<b>|<a |javascript/)
    expect(message.html).toContain('<strong>Sprint 1&quot;:</strong> Ends &lt;')
    expect(message.links).toBe(0)
  })
})

it('tells people who do not know the board what a signal says, without its names', () => {
  expect(outsideTitle(blocked)).toBe(`${blocked.title}.`)
  const titled = (id: 'wip-concentration' | 'sprint-carry-over') =>
    outsideTitle({ ...blocked, id, title: 'Work is piling up in “Fiona”' })
  expect(titled('wip-concentration')).toBe('Work is piling up in one stage.')
  // One item or several: people outside the team are not told how many.
  expect(titled('sprint-carry-over')).toBe(
    'Work was carried over into the sprint.',
  )
})

it('hands a card the first point without its full stop, and nothing when all is well', () => {
  expect(
    buildBriefText({ ...base, signals: [delayed, blocked] }),
  ).toMatchObject({ raised: 2, first: '4 items past the usual 21 days' })
  expect(buildBriefText({ ...base, signals: [healthy] })).not.toHaveProperty(
    'first',
  )
})
