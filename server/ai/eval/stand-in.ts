import { MockAgent, setGlobalDispatcher } from 'undici'

/*
 * Plays OpenAI for run.test.ts, which loads it into the runner's process: a
 * model that takes tools at /v1/responses only. Nothing leaves the computer;
 * each request it gets is one line on stderr.
 */
const agent = new MockAgent()
agent.disableNetConnect()
setGlobalDispatcher(agent)

const answered = (output: object[], input: number, written: number) => ({
  object: 'response',
  status: 'completed',
  store: false,
  output,
  usage: { input_tokens: input, output_tokens: written },
})

agent
  .get('https://api.openai.com')
  .intercept({ path: () => true, method: 'POST' })
  .reply((request): { statusCode: number; data: object } => {
    const text = request.body as string
    const { tools } = JSON.parse(text) as { tools?: unknown }
    console.error(
      `asked ${request.path} ${tools ? 'with tools' : 'without tools'}`,
    )
    if (request.path === '/v1/responses')
      return {
        statusCode: 200,
        data: text.includes('function_call_output')
          ? answered(
              [
                {
                  type: 'message',
                  role: 'assistant',
                  content: [
                    { type: 'output_text', text: 'EVAL-101 went quiet.' },
                  ],
                },
              ],
              2_000,
              100,
            )
          : answered(
              [
                {
                  id: 'rs_1',
                  type: 'reasoning',
                  summary: [],
                  encrypted_content: 'sealed',
                },
                {
                  id: 'fc_1',
                  type: 'function_call',
                  call_id: 'call_1',
                  name: 'get_items',
                  arguments: '{"keys":["EVAL-101"],"detail":true}',
                },
              ],
              1_000,
              50,
            ),
      }
    if (tools)
      return {
        statusCode: 400,
        data: {
          error: {
            message:
              'Function tools with reasoning_effort are not supported for this model in /v1/chat/completions. To use function tools, use /v1/responses.',
          },
        },
      }
    // The grader asks without tools.
    return {
      statusCode: 200,
      data: {
        choices: [
          {
            message: {
              content:
                '{"correct":true,"invented":false,"actionable":true,"why":"Made up."}',
            },
          },
        ],
        usage: { prompt_tokens: 500, completion_tokens: 10 },
      },
    }
  })
  .persist()
