import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type RefObject,
} from 'react'
import {
  GlassButton,
  GlassInput,
  GlassSelect,
  SegmentedControl,
  StatusMessage,
} from '../../components/ui'
import { workspaceRequest } from '../../lib/workspace/api'
import {
  AI_PRESETS,
  aiChoiceOf,
  aiModelField,
  aiProviderOf,
  aiServiceName,
  type AiChoice,
} from '../../lib/workspace/ai-choices'
import { parseAiExample, type AiExample } from '../../lib/workspace/ai-example'
import type { WorkspaceSession } from '../../lib/workspace/model'

interface AiModelOption {
  id: string
  label: string
}

const services: ReadonlyArray<{ value: AiChoice; label: string }> = [
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'gemini', label: 'Gemini' },
  { value: 'grok', label: 'Grok' },
  { value: 'custom', label: 'Company' },
]

const keyHelp: Record<AiChoice, { text: string; href?: string }> = {
  anthropic: {
    text: 'Create a key in the Anthropic Console',
    href: 'https://console.anthropic.com/settings/keys',
  },
  openai: {
    text: 'Create a key on the OpenAI platform',
    href: 'https://platform.openai.com/api-keys',
  },
  gemini: {
    text: 'Create a key in Google AI Studio',
    href: 'https://aistudio.google.com/apikey',
  },
  grok: {
    text: 'Create a key in the xAI Console',
    href: 'https://console.x.ai',
  },
  custom: {
    text: 'A company AI gateway, Azure OpenAI, OpenRouter or a local model server, speaking OpenAI, Anthropic or Gemini style.',
  },
}

/** Where "Check and save" sends the key. Empty while no address is typed. */
function destinationOf(
  choice: AiChoice,
  typedEndpoint: string,
  savedHost = '',
): string {
  if (choice === 'anthropic') return 'api.anthropic.com'
  if (choice === 'openai') return 'api.openai.com'
  if (choice !== 'custom') return AI_PRESETS[choice].host
  if (!typedEndpoint.trim()) return savedHost
  try {
    return new URL(typedEndpoint.trim()).host
  } catch {
    return ''
  }
}

const OTHER_MODEL = '__other__'
/** A check usually takes a few seconds. After this, it says what it waits for. */
const LONG_CHECK_MS = 10_000

/**
 * The form for the workspace's AI key. The key goes to the server once, when
 * "Check and save" is pressed, and is never shown again.
 */
export function AiKeyForm({
  session,
  service: startsWith,
  short = false,
  busy,
  checking,
  onBusy,
  onSaved,
  onCancel,
}: {
  session: WorkspaceSession
  /** The service it opens on. */
  service: AiChoice
  /**
   * For the first page, where the service is chosen and named beside the form:
   * the fields come first, and what most people leave alone is folded away.
   */
  short?: boolean
  busy: boolean
  /** The check under way. Cancel ends it here, and then nothing is saved. */
  checking: RefObject<AbortController | null>
  onBusy: (busy: boolean) => void
  onSaved: (session: WorkspaceSession) => void
  /** Left out where the way back stands beside the form's heading. */
  onCancel?: () => void
}) {
  const current = session.ai
  const currentChoice = current ? aiChoiceOf(current) : undefined
  // What the person picked; Gemini and Grok are saved as known endpoints.
  const [service, setService] = useState(startsWith)
  const keepsKey = !!current && currentChoice === service
  const [apiKey, setApiKey] = useState('')
  const [model, setModel] = useState(keepsKey ? aiModelField(current) : '')
  const [typedEndpoint, setEndpoint] = useState('')
  // From a pasted example request: the exact format and key header, which
  // the server then uses instead of working them out.
  const [example, setExample] = useState('')
  const [hints, setHints] = useState<AiExample | null>(null)
  const applyExample = (text: string) => {
    setExample(text)
    if (!text.trim()) {
      setHints(null)
      return
    }
    const parsed = parseAiExample(text)
    setHints(parsed)
    if (parsed.endpoint && !parsed.unsupported) setEndpoint(parsed.endpoint)
    if (parsed.model && !parsed.unsupported) setModel(parsed.model)
  }
  const endpoint =
    service === 'gemini' || service === 'grok'
      ? AI_PRESETS[service].endpoint
      : typedEndpoint
  const [error, setError] = useState('')
  const [models, setModels] = useState<AiModelOption[]>([])
  const [modelsState, setModelsState] = useState<
    'idle' | 'loading' | 'ready' | 'failed'
  >('idle')
  const [customModel, setCustomModel] = useState(false)
  // The button is disabled while the key is checked, which takes the keyboard
  // away from it: after each refusal it goes back there, or to the model's
  // field when the endpoint asked for one.
  const [refusal, setRefusal] = useState({ times: 0, asksModel: false })
  const [long, setLong] = useState(false)
  useEffect(() => {
    if (!busy) return
    const timer = setTimeout(() => setLong(true), LONG_CHECK_MS)
    return () => {
      clearTimeout(timer)
      setLong(false)
    }
  }, [busy])
  const modelInput = useRef<HTMLInputElement>(null)
  const submitButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!refusal.times) return
    if (refusal.asksModel) modelInput.current?.focus()
    else submitButton.current?.focus()
  }, [refusal])

  // The models of the saved key, asked of the service it was saved for. A key
  // that is being typed goes nowhere: it leaves with "Check and save" only,
  // so it cannot reach a service that is not chosen yet or an address that is
  // half typed.
  const canList = keepsKey && !apiKey.trim() && !typedEndpoint.trim()
  useEffect(() => {
    if (!canList) {
      setModels([])
      setModelsState('idle')
      return
    }
    const controller = new AbortController()
    setModelsState('loading')
    workspaceRequest<{ models: AiModelOption[] }>(
      '/api/workspace/ai-models',
      'POST',
      {},
      controller.signal,
    )
      .then(({ models: listed }) => {
        setModels(listed)
        setModelsState(listed.length ? 'ready' : 'failed')
        setCustomModel(false)
      })
      .catch(() => {
        if (controller.signal.aborted) return
        setModels([])
        setModelsState('failed')
      })
    return () => controller.abort()
  }, [canList])

  async function save(event: FormEvent) {
    event.preventDefault()
    const check = new AbortController()
    checking.current = check
    onBusy(true)
    setError('')
    try {
      const result = await workspaceRequest<{ session: WorkspaceSession }>(
        '/api/workspace/ai-settings',
        'PUT',
        {
          provider: aiProviderOf(service),
          apiKey,
          model,
          endpoint,
          ...(service === 'custom' && hints?.format && !hints.unsupported
            ? { format: hints.format, keyHeader: hints.keyHeader }
            : {}),
        },
        check.signal,
      )
      onSaved(result.session)
    } catch (caught) {
      if (check.signal.aborted) return
      setError(caught instanceof Error ? caught.message : 'Could not save.')
      // The endpoint needs a model name Steerloom could not find: ask for it.
      const asksModel =
        (caught as { reason?: unknown } | null)?.reason === 'ai-model-required'
      if (asksModel) setCustomModel(true)
      setRefusal(({ times }) => ({ times: times + 1, asksModel }))
    } finally {
      if (!check.signal.aborted) onBusy(false)
    }
  }

  const company = service === 'custom'
  const help = keyHelp[service]
  const destination = destinationOf(
    service,
    typedEndpoint,
    keepsKey ? current?.endpointHost : '',
  )

  const addressField = (
    <label>
      Endpoint address
      <GlassInput
        type="url"
        value={typedEndpoint}
        onChange={(event) => {
          setEndpoint(event.target.value)
          // A hand-edited address means the example no longer applies.
          setHints(null)
          setExample('')
        }}
        placeholder={
          keepsKey
            ? `Leave empty to keep ${current?.endpointHost ?? 'the saved endpoint'}`
            : 'https://ai-gateway.yourcompany.com/v1'
        }
        required={!keepsKey}
        readOnly={busy}
        maxLength={300}
        aria-describedby={short ? undefined : 'ai-endpoint-help'}
      />
    </label>
  )
  const exampleField = (
    <>
      <label>
        Example request
        <textarea
          className="glass-input home-ai__example-text"
          value={example}
          onChange={(event) => applyExample(event.target.value)}
          placeholder={'curl https://… -H "api-key: …" -d \'{"model": …}\''}
          rows={4}
          readOnly={busy}
          spellCheck={false}
        />
      </label>
      <p className="metadata-copy" aria-live="polite">
        {!hints
          ? 'Steerloom reads the address, the key header, the API style and the model from it, never your key.'
          : hints.unsupported
            ? `This example uses ${hints.unsupported}, which Steerloom does not speak yet. Ask your AI team for an example in OpenAI, Anthropic or Gemini style.`
            : hints.format && hints.endpoint
              ? `Recognised: ${{ openai: 'OpenAI style', anthropic: 'Anthropic style', gemini: 'Gemini style' }[hints.format]} at ${destinationOf('custom', hints.endpoint)}${hints.keyHeader ? `, key in ${hints.keyHeader === 'authorization' ? 'Authorization' : hints.keyHeader}` : ''}${hints.model ? `, model ${hints.model}` : ''}. Add your key and save.`
              : 'Steerloom could not read a request from this. Paste only the curl example, with its address and headers.'}
      </p>
    </>
  )
  const keyField = (
    <label>
      API key
      <GlassInput
        type="password"
        value={apiKey}
        onChange={(event) => setApiKey(event.target.value)}
        placeholder={keepsKey ? 'Leave empty to keep the saved key' : ''}
        autoComplete="off"
        required={!keepsKey}
        readOnly={busy}
        maxLength={400}
      />
    </label>
  )
  const modelField =
    modelsState === 'ready' && !customModel ? (
      <label>
        Model
        <GlassSelect
          value={model}
          disabled={busy}
          onChange={(event) => {
            if (event.target.value === OTHER_MODEL) {
              setCustomModel(true)
              setModel('')
              return
            }
            setModel(event.target.value)
          }}
        >
          <option value="">Let Steerloom choose</option>
          {/* The saved model stays the choice when the list leaves it out. */}
          {model && !models.some((item) => item.id === model) && (
            <option value={model}>{model}</option>
          )}
          {models.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label === item.id ? item.id : `${item.label} (${item.id})`}
            </option>
          ))}
          <option value={OTHER_MODEL}>Other…</option>
        </GlassSelect>
      </label>
    ) : (
      <label>
        Model
        <GlassInput
          ref={modelInput}
          value={model}
          onChange={(event) => setModel(event.target.value)}
          placeholder={
            service === 'anthropic'
              ? 'Optional: Claude Sonnet if left empty'
              : 'Optional: found automatically'
          }
          readOnly={busy}
          maxLength={100}
        />
      </label>
    )
  const problem = error ? (
    <StatusMessage variant="error">{error}</StatusMessage>
  ) : (
    long && (
      <StatusMessage>
        Still waiting for an answer from {destination}. You can cancel
        {company && ' and check the address'}.
      </StatusMessage>
    )
  )
  const submit = (
    <GlassButton
      ref={submitButton}
      type="submit"
      variant="primary"
      className={short ? 'home-form__submit' : undefined}
      disabled={busy}
      aria-describedby="ai-key-destination"
    >
      {busy ? 'Checking key…' : 'Check and save'}
    </GlassButton>
  )

  if (short) {
    // Asked for in the open once it matters: a saved key's own models, or an
    // endpoint that does not answer without a name.
    const modelFirst = keepsKey || customModel
    return (
      <form
        className="workspace-form home-form"
        onSubmit={(event) => void save(event)}
        aria-busy={busy}
      >
        {company && addressField}
        {keyField}
        {help.href && (
          <p className="metadata-copy">
            <a href={help.href} target="_blank" rel="noreferrer">
              {help.text}
            </a>
            , billed by use.
          </p>
        )}
        {modelFirst && modelField}
        {(company || !modelFirst) && (
          <details className="workspace-disclosure">
            <summary>
              {!company
                ? 'Model (optional)'
                : modelFirst
                  ? 'Example request (optional)'
                  : 'Model or example request (optional)'}
            </summary>
            <div className="home-form__fields">
              {!modelFirst && modelField}
              {company && exampleField}
            </div>
          </details>
        )}
        <p id="ai-key-destination" className="metadata-copy home-form__privacy">
          {keepsKey ? 'A new key' : 'The key'} goes to{' '}
          {destination ? <strong>{destination}</strong> : 'this address'} when
          you press the button.{' '}
          {session.workspaceId
            ? 'It is kept encrypted on the server, for everyone in this workspace.'
            : 'It is kept encrypted on this computer.'}
          {currentChoice &&
            !keepsKey &&
            ` It replaces the saved ${currentChoice === 'custom' ? 'company' : aiServiceName(currentChoice)} key.`}
        </p>
        {problem}
        {submit}
      </form>
    )
  }
  return (
    <form
      className="workspace-form home-form home-ai__form"
      onSubmit={(event) => void save(event)}
      aria-busy={busy}
    >
      <SegmentedControl
        label="AI provider"
        options={services}
        disabled={busy}
        value={service}
        onChange={(value) => {
          setService(value)
          setError('')
          if (value !== currentChoice) setModel('')
        }}
      />
      <p className="metadata-copy home-form__hint">
        {help.href ? (
          <>
            <a href={help.href} target="_blank" rel="noreferrer">
              {help.text}
            </a>
            . An API key is not part of a ChatGPT or Claude subscription: the
            provider bills it by use.
          </>
        ) : (
          help.text
        )}
      </p>
      {company && (
        <>
          {addressField}
          <p id="ai-endpoint-help" className="metadata-copy">
            The base address is enough, as your AI team or the provider gives
            it, for example <code>https://ai-gateway.yourcompany.com/v1</code>{' '}
            or{' '}
            <code>
              https://your-name.openai.azure.com/openai/deployments/your-deployment
            </code>
            . Steerloom adds the rest and works out how the gateway wants the
            key sent.
          </p>
          <details className="home-ai__example" open={!!example}>
            <summary>
              Have an example request from your AI team? Paste it here
            </summary>
            {exampleField}
          </details>
        </>
      )}
      {keyField}
      {modelField}
      {canList && (
        <p className="metadata-copy" aria-live="polite">
          {modelsState === 'ready'
            ? `${models.length} models available to your saved key.`
            : modelsState === 'failed'
              ? 'Steerloom finds the model when you save. If it can’t, it will say where to look.'
              : 'Checking which models your saved key can use…'}
        </p>
      )}
      <p id="ai-key-destination" className="metadata-copy">
        Steerloom sends your key to{' '}
        <strong>{destination || 'the endpoint address above'}</strong> when you
        press Check and save, and nowhere else. It stores the key encrypted and
        never shows it again. Usage is billed to the key&apos;s account.
      </p>
      {problem}
      <div className="home-ai__actions">
        {submit}
        {onCancel && (
          <GlassButton variant="quiet" onClick={onCancel}>
            Cancel
          </GlassButton>
        )}
      </div>
    </form>
  )
}
