/*
 * Opening the feedback form from a page, already started: a page that knows
 * what someone is doing (installing, say) hands over the kind and the first
 * lines, and the feedback button shows its form with them. Nothing is sent
 * until the person sends it.
 */
export interface FeedbackDraft {
  kind: 'idea' | 'problem' | 'liked'
  message: string
}

const listeners = new Set<(draft: FeedbackDraft) => void>()

export function openFeedback(draft: FeedbackDraft) {
  for (const listener of listeners) listener(draft)
}

export function onFeedbackOpen(
  listener: (draft: FeedbackDraft) => void,
): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
