import { Fragment, type CSSProperties } from 'react'
import { SpotIcon } from '../../../components/SpotIcon'

const delay = (ms: number) => ({ '--sl-delay': `${ms}ms` }) as CSSProperties

const nodes = [
  {
    kind: 'board',
    tone: 'jira',
    title: 'Your board',
    body: 'Jira, Trello or Azure DevOps (Preview).',
  },
  {
    kind: 'runs-anywhere',
    tone: 'machine',
    title: 'Your computer',
    body: 'Steerloom runs here and calculates every metric in memory.',
  },
  {
    kind: 'briefing',
    tone: 'report',
    title: 'Your reports',
    body: 'Briefings and a weekly status, in your browser.',
  },
] as const

const wires = ['reads, never writes', 'calculated in memory']

const guarantees = [
  'Tokens and keys are encrypted',
  'No account, no syncing',
  'No telemetry',
]

/** Your board → Your computer → Your reports data path. */
export function LocalFlow() {
  return (
    <section
      className="lp-how lp-glass"
      id="local-how"
      aria-labelledby="local-how-title"
    >
      <div className="lp-how__heading">
        <h2 id="local-how-title">How local works</h2>
      </div>
      <div className="lp-boundary">
        <span className="lp-boundary__tag">No Steerloom server</span>
        <div className="lp-flow" role="list">
          {nodes.map((node, index) => (
            <Fragment key={node.title}>
              <div role="listitem" className="lp-flow__node">
                <span
                  className={`lp-flow__tile lp-flow__tile--${node.tone}`}
                  aria-hidden="true"
                >
                  <SpotIcon
                    name={node.kind}
                    size={64}
                    animate
                    style={delay(index * 160)}
                  />
                </span>
                <strong>{node.title}</strong>
                <span>{node.body}</span>
              </div>
              {wires[index] && (
                <div className="lp-flow__wire" aria-hidden="true">
                  <span className="lp-flow__line">
                    <span className="sl-packet" style={delay(index * 1300)} />
                  </span>
                  <span className="lp-flow__label">{wires[index]}</span>
                </div>
              )}
            </Fragment>
          ))}
        </div>
      </div>
      <div className="lp-guarantee">
        <span className="lp-guarantee__shield" aria-hidden="true">
          <SpotIcon name="secure" size={48} />
        </span>
        <div>
          <p>
            <strong>Board data is never sent to Steerloom.</strong> Items,
            titles and comments stay in memory: never saved, never logged. If
            you connect an AI, your questions go to that service with the board
            data behind them.
          </p>
          <ul className="lp-guarantee__facts">
            {guarantees.map((fact) => (
              <li key={fact}>{fact}</li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}
