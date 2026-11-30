// Groq chat client. Per-minute limits are waited out, daily limits throw DailyLimitError.
import { env } from '../config/env.js';

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';

export class DailyLimitError extends Error {}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// "Please try again in 2.5s" or "in 1m3.2s"
function waitFromMessage(message) {
  const match = /try again in (?:(\d+)m)?([\d.]+)s/i.exec(message ?? '');
  if (!match) return null;
  return (Number(match[1] ?? 0) * 60 + Number(match[2])) * 1000;
}

// The JSON at the end of a reply that has working before it
export function lastJsonObject(text) {
  const cleaned = String(text)
    .replace(/```(json)?/g, '')
    .trim();
  for (
    let start = cleaned.lastIndexOf('{');
    start >= 0;
    start = cleaned.lastIndexOf('{', start - 1)
  ) {
    try {
      return JSON.parse(cleaned.slice(start, cleaned.lastIndexOf('}') + 1));
    } catch {
      // try an earlier "{"
    }
  }
  throw new Error('no JSON in reply');
}

// Returns the reply parsed as JSON. Turn jsonMode off when the model should show working first.
// Inside an API request, pass a small `retries` and `timeoutMs` so nobody waits for minutes
export async function groqJson({
  model,
  messages,
  options = {},
  jsonMode = true,
  retries = 6,
  timeoutMs = 120_000,
}) {
  if (!env.groqApiKey) throw new Error('GROQ_API_KEY is not set in .env');

  for (let attempt = 1; ; attempt++) {
    const res = await fetch(GROQ_URL, {
      method: 'POST',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Authorization: `Bearer ${env.groqApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages,
        ...(jsonMode && { response_format: { type: 'json_object' } }),
        ...options,
      }),
    });
    const body = await res.json().catch(() => ({}));

    if (res.ok) {
      const content = body.choices?.[0]?.message?.content ?? '';
      try {
        const data = jsonMode ? JSON.parse(content) : lastJsonObject(content);
        return { data, usage: body.usage };
      } catch {
        if (attempt > retries) throw new Error(`${model} did not reply with JSON`);
        continue;
      }
    }

    const message = body.error?.message ?? `HTTP ${res.status}`;

    if (res.status === 429) {
      if (/per day|\(RPD\)|\(TPD\)/i.test(message)) throw new DailyLimitError(message);
      if (attempt > retries) throw new Error(`${model}: ${message}`);
      const wait = waitFromMessage(message) ?? Number(res.headers.get('retry-after') ?? 10) * 1000;
      await sleep(wait + 500);
      continue;
    }

    // Groq busy, or the model's JSON was invalid
    const flaky = res.status >= 500 || body.error?.code === 'json_validate_failed';
    if (flaky && attempt <= retries) {
      await sleep(attempt * 5000);
      continue;
    }

    throw new Error(`${model}: ${message}`);
  }
}
