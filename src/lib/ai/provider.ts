/**
 * The transport half of the AI adapter: one function that sends a system prompt and a
 * user message to whichever provider is configured and returns the text and token
 * counts. No retries, validation or prompts here (see index.ts). Plain `fetch`, so
 * there is no SDK to keep in step and the timeout covers the whole exchange.
 */

export type Env = Readonly<Record<string, string | undefined>>;

/** `off` means no AI at all: every caller takes its deterministic fallback. */
export type ProviderName = 'santai' | 'anthropic' | 'openai' | 'off';

export const PROVIDER_NAMES = ['santai', 'anthropic', 'openai', 'off'] as const;

/**
 * AI_PROVIDER picks the provider. Unset means Santai AI when the platform's broker
 * variables are there and `off` when they aren't, so a bare checkout never calls out.
 * An unrecognised value also means `off` (env.ts refuses to boot on it, so this only
 * matters to callers that skip the boot check, such as scripts).
 */
export function configuredProvider(env: Env): ProviderName {
  const value = env.AI_PROVIDER?.trim().toLowerCase();
  if (!value)
    return env.SANTAI_AI_BASE_URL?.trim() && env.SANTAI_AI_TOKEN?.trim() ? 'santai' : 'off';
  return (PROVIDER_NAMES as readonly string[]).includes(value) ? (value as ProviderName) : 'off';
}

export type AskArgs = { system: string; user: string; maxTokens: number };
export type Raw = { text: string; inputTokens: number | null; outputTokens: number | null };

/**
 * The provider said no for a reason the app's author has to fix (a key that's wrong or
 * missing, AI switched off, a spending limit). Retrying can't help, so callers don't.
 */
export class AiRefused extends Error {
  override name = 'AiRefused';
}

export type Transport = {
  env: () => Env;
  fetch: typeof fetch;
  timeoutMs: number;
};

const ANTHROPIC_VERSION = '2023-06-01';
const DEFAULT_ANTHROPIC_MODEL = 'claude-haiku-5-5';
const DEFAULT_OPENAI_MODEL = 'gpt-6-luna';
// The broker runs whatever model the app is set to; the id it's sent is only a placeholder.
const BROKER_MODEL = 'anthropic-claude-bedrock-haiku5.5';
const PATH_TTL_MS = 5_000;

/**
 * Who answers right now. On Santai AI the author can switch to their own key from the
 * publish panel, and the app follows on its next call, so the broker is asked (cached
 * for a few seconds). A failed lookup keeps the last answer.
 */
export function createProviderResolver(transport: Transport) {
  let path: { provider: 'santai' | 'own_key'; at: number } = { provider: 'santai', at: 0 };

  return async function resolve(): Promise<ProviderName> {
    const env = transport.env();
    const configured = configuredProvider(env);
    if (configured !== 'santai') return configured;

    const base = env.SANTAI_AI_BASE_URL?.trim().replace(/\/+$/, '');
    const token = env.SANTAI_AI_TOKEN?.trim();
    if (!base || !token) return 'off';

    if (Date.now() - path.at >= PATH_TTL_MS) {
      try {
        const res = await transport.fetch(`${base}/provider`, {
          headers: { 'x-api-key': token },
          signal: AbortSignal.timeout(transport.timeoutMs),
        });
        if (res.ok) {
          const body = (await res.json()) as { provider?: unknown };
          if (body.provider === 'santai' || body.provider === 'own_key') {
            path = { provider: body.provider, at: Date.now() };
          }
        }
      } catch {
        /* keep the last answer */
      }
    }
    // The author's own key is OpenAI's (their answer when asked). Never falls back to the
    // broker: that would bill the owner for a path they switched off.
    return path.provider === 'own_key' ? 'openai' : 'santai';
  };
}

/** Sends one prompt to `provider` and returns the model's text. Throws on any failure. */
export async function callModel(
  provider: Exclude<ProviderName, 'off'>,
  { system, user, maxTokens }: AskArgs,
  { env: readEnv, fetch: send, timeoutMs }: Transport,
): Promise<Raw> {
  const env = readEnv();
  const signal = AbortSignal.timeout(timeoutMs);

  if (provider === 'openai') {
    const key = env.OPENAI_API_KEY?.trim();
    if (!key) throw new AiRefused('OPENAI_API_KEY is not set');
    const body = await post(send, 'https://api.openai.com/v1/chat/completions', signal, {
      authorization: `Bearer ${key}`,
      body: {
        model: env.AI_MODEL?.trim() || DEFAULT_OPENAI_MODEL,
        max_completion_tokens: maxTokens,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      },
    });
    const data = body as {
      choices?: { message?: { content?: unknown } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const text = data.choices?.[0]?.message?.content;
    return {
      text: typeof text === 'string' ? text : '',
      inputTokens: data.usage?.prompt_tokens ?? null,
      outputTokens: data.usage?.completion_tokens ?? null,
    };
  }

  // santai (the broker) and anthropic both speak the Messages API.
  const viaBroker = provider === 'santai';
  const key = viaBroker ? env.SANTAI_AI_TOKEN?.trim() : env.ANTHROPIC_API_KEY?.trim();
  const base = viaBroker
    ? env.SANTAI_AI_BASE_URL?.trim().replace(/\/+$/, '')
    : 'https://api.anthropic.com';
  if (!key || !base) {
    throw new AiRefused(viaBroker ? 'Santai AI is not configured' : 'ANTHROPIC_API_KEY is not set');
  }
  const body = await post(send, `${base}/v1/messages`, signal, {
    'x-api-key': key,
    'anthropic-version': ANTHROPIC_VERSION,
    body: {
      model: viaBroker ? BROKER_MODEL : env.AI_MODEL?.trim() || DEFAULT_ANTHROPIC_MODEL,
      max_tokens: Math.min(maxTokens, 2048), // the broker's cap
      system,
      messages: [{ role: 'user', content: user }],
    },
  });
  const data = body as {
    content?: { type?: string; text?: string }[];
    usage?: { input_tokens?: number; output_tokens?: number };
  };
  return {
    text: (data.content ?? [])
      .map((block) => (block.type === 'text' ? (block.text ?? '') : ''))
      .join(''),
    inputTokens: data.usage?.input_tokens ?? null,
    outputTokens: data.usage?.output_tokens ?? null,
  };
}

async function post(
  send: typeof fetch,
  url: string,
  signal: AbortSignal,
  { body, ...headers }: { body: unknown } & Record<string, string | unknown>,
): Promise<unknown> {
  const res = await send(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(headers as Record<string, string>) },
    body: JSON.stringify(body),
    signal,
  });
  if (res.status === 401 || res.status === 402 || res.status === 403) {
    throw new AiRefused(`provider answered ${res.status}`);
  }
  if (!res.ok) throw new Error(`provider answered ${res.status}`);
  return res.json();
}
