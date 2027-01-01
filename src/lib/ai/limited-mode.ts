/**
 * Why an AI service answers without Steerloom's tools, as the server found
 * out by asking it (server/ai/limited.ts):
 * - tools: it takes none, for this model, wherever it was asked
 * - address: the saved address takes none, and the newer one is not there
 * - access: the key may not use the newer address
 * - storage: the newer address may save the conversation
 * - busy: the newer address gave no answer this time
 */
export type AiLimit = 'tools' | 'address' | 'access' | 'storage' | 'busy'

/** Why the chat is in Limited mode, and what gets it out. */
export const LIMITED_MODE: Record<AiLimit, string> = {
  tools: 'Your AI service refuses them for this model. Choose another model.',
  address:
    'This AI address refuses them for this model. Ask your AI team for one that ends in /v1/responses, or choose another model.',
  access:
    'They need /v1/responses, which your AI key may not use. Get it allowed, or choose another model.',
  storage:
    'With them, your AI service may save the chat. Ask your AI team to allow store: false, then save the key again, or choose another model.',
  busy: 'Your AI service gave no answer with them just now. Steerloom tries again later.',
}
