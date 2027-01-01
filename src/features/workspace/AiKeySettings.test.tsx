import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { WorkspaceSession } from '../../lib/workspace/model'
import { AiKeySettings } from './AiKeySettings'

const mocks = vi.hoisted(() => ({ request: vi.fn() }))
vi.mock('../../lib/workspace/api', () => ({ workspaceRequest: mocks.request }))
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

const session = (ai?: WorkspaceSession['ai']): WorkspaceSession => ({
  user: { id: 'fictional', username: 'tester' },
  workspaceName: 'Test',
  workspaceRole: 'owner',
  connections: [],
  dashboards: [],
  ...(ai ? { ai } : {}),
})

async function fillCompanyEndpoint() {
  fireEvent.click(screen.getByRole('button', { name: 'Connect an AI key' }))
  fireEvent.click(screen.getByRole('button', { name: 'Company' }))
  fireEvent.change(screen.getByLabelText('Endpoint address'), {
    target: { value: 'https://ai.example.com/v1' },
  })
  fireEvent.change(screen.getByLabelText('API key'), {
    target: { value: 'fictional-company-key-123456' },
  })
}

it('saves a company endpoint without a model name and says which model answered', async () => {
  mocks.request.mockImplementation((path: string) =>
    path === '/api/workspace/ai-models'
      ? Promise.reject(new Error('Not available'))
      : Promise.resolve({
          session: session({
            provider: 'custom',
            model: 'company-llm-2',
            endpointHost: 'ai.example.com',
          }),
        }),
  )
  const onSession = vi.fn()
  render(<AiKeySettings session={session()} onSession={onSession} />)
  await fillCompanyEndpoint()
  const model = screen.getByLabelText('Model')
  expect(model).not.toBeRequired()
  expect(model).toHaveAttribute('placeholder', 'Optional: found automatically')
  await act(async () => {
    fireEvent.submit(model.closest('form')!)
  })
  expect(mocks.request).toHaveBeenCalledWith(
    '/api/workspace/ai-settings',
    'PUT',
    expect.objectContaining({ provider: 'custom', model: '' }),
    expect.any(AbortSignal),
  )
  expect(screen.getByRole('status')).toHaveTextContent(
    'Saved. The key works, using company-llm-2.',
  )
})

it('asks for the model, with focus, only when the endpoint needs one', async () => {
  mocks.request.mockImplementation((path: string) =>
    path === '/api/workspace/ai-models'
      ? Promise.reject(new Error('Not available'))
      : Promise.reject(
          Object.assign(
            new Error(
              'This endpoint needs a model or deployment name. You’ll find it where you got the key.',
            ),
            { reason: 'ai-model-required' },
          ),
        ),
  )
  render(<AiKeySettings session={session()} onSession={vi.fn()} />)
  await fillCompanyEndpoint()
  await act(async () => {
    fireEvent.submit(screen.getByLabelText('Model').closest('form')!)
  })
  expect(screen.getByRole('alert')).toHaveTextContent('needs a model')
  await waitFor(() => expect(screen.getByLabelText('Model')).toHaveFocus())
})

it('names a gateway default in plain words', () => {
  render(
    <AiKeySettings
      session={session({
        provider: 'custom',
        model: '(gateway default)',
        endpointHost: 'ai.example.com',
      })}
      onSession={vi.fn()}
    />,
  )
  expect(
    screen.getByText(/the gateway’s default model · ai\.example\.com/),
  ).toBeInTheDocument()
})

it('starts with the service whose mark was picked, and saves Gemini as its known endpoint', async () => {
  mocks.request.mockResolvedValue({
    session: session({
      provider: 'custom',
      model: 'gemini-2.5-flash',
      endpointHost: 'generativelanguage.googleapis.com',
    }),
  })
  render(<AiKeySettings session={session()} onSession={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: 'Connect Gemini' }))
  expect(screen.getByRole('button', { name: 'Gemini' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  expect(
    screen.getByRole('link', { name: 'Create a key in Google AI Studio' }),
  ).toBeVisible()
  expect(screen.queryByLabelText('Endpoint address')).not.toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('API key'), {
    target: { value: 'fictional-gemini-key' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Check and save' }))
  await waitFor(() =>
    expect(mocks.request).toHaveBeenCalledWith(
      '/api/workspace/ai-settings',
      'PUT',
      {
        provider: 'custom',
        apiKey: 'fictional-gemini-key',
        model: '',
        endpoint:
          'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      },
      expect.any(AbortSignal),
    ),
  )
})

it('in the AI panel: no card heading, the form open from the start, and says when it saved', async () => {
  mocks.request.mockResolvedValue({
    session: session({ provider: 'anthropic', model: 'claude-sonnet-5-5' }),
  })
  const onSaved = vi.fn()
  render(
    <AiKeySettings
      session={session()}
      onSession={vi.fn()}
      compact
      onSaved={onSaved}
    />,
  )
  expect(screen.queryByRole('heading', { name: 'AI assistant' })).toBeNull()
  expect(screen.getByText(/works for everyone in Test/)).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('API key'), {
    target: { value: 'fictional-anthropic-key-123456' },
  })
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Check and save' }))
  })
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
})

it('sends a typed key nowhere before Check and save, whatever is chosen or typed meanwhile', async () => {
  vi.useFakeTimers()
  try {
    mocks.request.mockRejectedValue(new Error('Not available'))
    render(<AiKeySettings session={session()} onSession={vi.fn()} />)
    const wait = () => act(() => vi.advanceTimersByTime(60_000))
    fireEvent.click(screen.getByRole('button', { name: 'Connect an AI key' }))
    // The key first, as people paste it, then looking for the right service.
    fireEvent.change(screen.getByLabelText('API key'), {
      target: { value: 'fictional-company-key-123456' },
    })
    wait()
    for (const name of ['OpenAI', 'Gemini', 'Grok', 'Anthropic', 'Company']) {
      fireEvent.click(screen.getByRole('button', { name }))
      wait()
    }
    // The address by hand: on the way it names other companies' servers.
    const address = screen.getByLabelText('Endpoint address')
    for (const value of [
      'https://ai.example',
      'https://ai.example.com',
      'https://ai.example.com/v1',
    ]) {
      fireEvent.change(address, { target: { value } })
      wait()
    }
    fireEvent.blur(address)
    wait()
    expect(mocks.request).not.toHaveBeenCalled()

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Check and save' }))
    })
    wait()
    // One press, one request, with the address as it stands now.
    expect(mocks.request).toHaveBeenCalledTimes(1)
    expect(mocks.request).toHaveBeenCalledWith(
      '/api/workspace/ai-settings',
      'PUT',
      expect.objectContaining({
        provider: 'custom',
        apiKey: 'fictional-company-key-123456',
        endpoint: 'https://ai.example.com/v1',
      }),
      expect.any(AbortSignal),
    )
    // Refused, the key stays in its box: correcting the address sends nothing.
    fireEvent.change(address, { target: { value: 'https://ai.example.org' } })
    wait()
    expect(mocks.request).toHaveBeenCalledTimes(1)
  } finally {
    vi.useRealTimers()
  }
})

it('locks the form while the key is checked, says what takes long, and ends the check on Cancel', async () => {
  vi.useFakeTimers()
  try {
    let refuses!: (reason: Error) => void
    mocks.request.mockReturnValue(
      new Promise((_resolve, reject) => (refuses = reject)),
    )
    render(<AiKeySettings session={session()} onSession={vi.fn()} />)
    await fillCompanyEndpoint()
    fireEvent.click(screen.getByRole('button', { name: 'Check and save' }))
    // The sentence beside the button names where the key is going now.
    for (const field of ['Endpoint address', 'Example request', 'API key'])
      expect(screen.getByLabelText(field)).toHaveAttribute('readonly')
    expect(screen.getByLabelText('Model')).toHaveAttribute('readonly')
    expect(screen.getByRole('button', { name: 'OpenAI' })).toBeDisabled()
    const waits =
      'Still waiting for an answer from ai.example.com. You can cancel and check the address.'
    expect(screen.queryByText(waits)).toBeNull()
    act(() => vi.advanceTimersByTime(10_000))
    expect(screen.getByText(waits)).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(mocks.request.mock.lastCall![3].aborted).toBe(true)
    await act(async () => refuses(new Error('Left.')))
    expect(screen.queryByRole('alert')).toBeNull()
    // Ready for another try, empty.
    fireEvent.click(screen.getByRole('button', { name: 'Connect an AI key' }))
    expect(screen.getByLabelText('API key')).toHaveValue('')
    expect(screen.getByLabelText('API key')).not.toHaveAttribute('readonly')
    expect(screen.getByRole('button', { name: 'Check and save' })).toBeEnabled()
  } finally {
    vi.useRealTimers()
  }
})

it('names the service or address the key goes to, beside the button', () => {
  render(<AiKeySettings session={session()} onSession={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: 'Connect an AI key' }))
  const said = () => screen.getByRole('button', { name: 'Check and save' })
  for (const [choice, host] of [
    ['Anthropic', 'api.anthropic.com'],
    ['OpenAI', 'api.openai.com'],
    ['Gemini', 'generativelanguage.googleapis.com'],
    ['Grok', 'api.x.ai'],
    ['Company', 'the endpoint address above'],
  ] as const) {
    fireEvent.click(screen.getByRole('button', { name: choice }))
    expect(said()).toHaveAccessibleDescription(
      new RegExp(
        `^Steerloom sends your key to ${host.replaceAll('.', '\\.')} when you press Check and save, and nowhere else`,
      ),
    )
  }
  fireEvent.change(screen.getByLabelText('Endpoint address'), {
    target: { value: 'https://ai.example.com/v1' },
  })
  expect(said()).toHaveAccessibleDescription(/ to ai\.example\.com when /)
})

it('lists the models of the saved key, and of no key that is typed', async () => {
  mocks.request.mockResolvedValue({
    models: [
      { id: 'claude-opus-5-5', label: 'Claude Opus 5.5' },
      { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
    ],
  })
  render(
    <AiKeySettings
      session={session({ provider: 'anthropic', model: 'claude-sonnet-5-5' })}
      onSession={vi.fn()}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Change key or model' }))
  expect(
    await screen.findByText('2 models available to your saved key.'),
  ).toBeInTheDocument()
  const list = screen.getByRole('combobox', { name: 'Model' })
  expect(list).toHaveValue('claude-sonnet-5-5')
  // Asked without a key or an address: Steerloom knows both.
  expect(mocks.request.mock.calls).toEqual([
    ['/api/workspace/ai-models', 'POST', {}, expect.any(AbortSignal)],
  ])

  fireEvent.change(screen.getByLabelText('API key'), {
    target: { value: 'another-fictional-key-123456' },
  })
  expect(screen.queryByRole('combobox', { name: 'Model' })).toBeNull()
  expect(screen.getByLabelText('Model')).toHaveValue('claude-sonnet-5-5')
  fireEvent.click(screen.getByRole('button', { name: 'OpenAI' }))
  expect(mocks.request).toHaveBeenCalledTimes(1)
})

it('keeps the saved model when the service’s list leaves it out', async () => {
  mocks.request.mockResolvedValue({
    models: [{ id: 'model-a', label: 'model-a' }],
  })
  render(
    <AiKeySettings
      session={session({
        provider: 'custom',
        model: 'team-alias',
        endpointHost: 'ai.example.com',
      })}
      onSession={vi.fn()}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Change key or model' }))
  expect(await screen.findByRole('combobox', { name: 'Model' })).toHaveValue(
    'team-alias',
  )
  expect(
    screen.getByRole('button', { name: 'Check and save' }),
  ).toHaveAccessibleDescription(/ to ai\.example\.com when /)
  // A new address means a new key: the saved one's list no longer applies.
  fireEvent.change(screen.getByLabelText('Endpoint address'), {
    target: { value: 'https://other.example.com' },
  })
  expect(screen.queryByRole('combobox', { name: 'Model' })).toBeNull()
  expect(mocks.request).toHaveBeenCalledTimes(1)
})

it('opens again on what is saved: the typed key and address are gone, the model is chosen', async () => {
  const saved = session({
    provider: 'custom',
    model: 'model-b',
    endpointHost: 'ai.example.com',
  })
  mocks.request.mockImplementation((path: string) =>
    Promise.resolve(
      path === '/api/workspace/ai-models'
        ? { models: ['model-a', 'model-b'].map((id) => ({ id, label: id })) }
        : { session: saved },
    ),
  )
  const { rerender } = render(
    <AiKeySettings session={session()} onSession={vi.fn()} />,
  )
  await fillCompanyEndpoint()
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Check and save' }))
  })
  rerender(<AiKeySettings session={saved} onSession={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: 'Change key or model' }))
  expect(await screen.findByRole('combobox', { name: 'Model' })).toHaveValue(
    'model-b',
  )
  expect(screen.getByLabelText('API key')).toHaveValue('')
  expect(screen.getByLabelText('Endpoint address')).toHaveValue('')

  // Cancel drops what was typed since, and the choice of another service.
  fireEvent.change(screen.getByLabelText('API key'), {
    target: { value: 'another-fictional-key-123456' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'OpenAI' }))
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  fireEvent.click(screen.getByRole('button', { name: 'Change key or model' }))
  expect(screen.getByRole('button', { name: 'Company' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  expect(screen.getByLabelText('API key')).toHaveValue('')
  expect(await screen.findByRole('combobox', { name: 'Model' })).toHaveValue(
    'model-b',
  )
})

it('fills the form from a whole mail with the address of its example request', () => {
  render(<AiKeySettings session={session()} onSession={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: 'Connect an AI key' }))
  fireEvent.click(screen.getByRole('button', { name: 'Company' }))
  const paste = (value: string) =>
    fireEvent.change(screen.getByLabelText('Example request'), {
      target: { value },
    })
  paste(
    `Guide: https://wiki.example.org/ai\ncurl https://ai.example.com/v1/chat/completions -H "api-key: K" -d '{"model":"company-model","messages":[]}'`,
  )
  expect(
    screen.getByText(
      'Recognised: OpenAI style at ai.example.com, key in api-key, model company-model. Add your key and save.',
    ),
  ).toBeInTheDocument()
  expect(screen.getByLabelText('Endpoint address')).toHaveValue(
    'https://ai.example.com/v1/chat/completions',
  )
  expect(
    screen.getByRole('button', { name: 'Check and save' }),
  ).toHaveAccessibleDescription(/ to ai\.example\.com when /)

  // OpenAI's newer interface: its address is saved as it stands.
  paste(
    `curl https://ai.example.com/v1/responses -H "Authorization: Bearer K" -d '{"model":"company-model","input":"Hi","store":false}'`,
  )
  expect(
    screen.getByText(
      'Recognised: OpenAI style at ai.example.com, key in Authorization, model company-model. Add your key and save.',
    ),
  ).toBeInTheDocument()
  expect(screen.getByLabelText('Endpoint address')).toHaveValue(
    'https://ai.example.com/v1/responses',
  )

  paste('curl https://ai.example.com/model/company-model/converse -d "{}"')
  expect(
    screen.getByText(
      'This example uses AWS Bedrock, which Steerloom does not speak yet. Ask your AI team for an example in OpenAI, Anthropic or Gemini style.',
    ),
  ).toBeInTheDocument()

  paste(
    'Guide: https://wiki.example.org/ai\nService: https://ai.example.com/gateway',
  )
  expect(
    screen.getByText(/^Steerloom could not read a request from this/),
  ).toBeInTheDocument()
})
