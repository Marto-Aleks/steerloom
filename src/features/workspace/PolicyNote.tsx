import { GlassPanel, StatusBadge } from '../../components/ui'
import type { LocalPolicy } from '../../lib/workspace/local-policy'

/**
 * “Managed by your organisation”: the rules an administrator set for
 * Steerloom on this computer, each in one line. Read-only; nothing here can
 * be changed in the app. Shown only when a policy file is in force.
 */
export function PolicyNote({ policy }: { policy: LocalPolicy | null }) {
  const rules = policy?.rules ?? []
  if (!policy?.managed || (!policy.problem && !rules.length)) return null
  return (
    <GlassPanel
      id="policy"
      className="home-ai"
      elevation="base"
      aria-labelledby="policy-title"
    >
      <div className="home-ai__intro">
        <div className="home-ai__lead">
          <div className="home-ai__heading">
            <div>
              <h3 id="policy-title" className="home-ai__title">
                Managed by your organisation
              </h3>
              {policy.problem && (
                <p className="metadata-copy" role="status">
                  The policy file could not be used. {policy.problem}
                </p>
              )}
            </div>
            <StatusBadge tone={policy.problem ? 'warning' : 'neutral'}>
              Read-only
            </StatusBadge>
          </div>
          {rules.length > 0 && (
            <ul className="policy-note__rules">
              {rules.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </GlassPanel>
  )
}
