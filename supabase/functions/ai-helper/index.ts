// Supabase Edge Function: /functions/v1/ai-helper
// Multi-provider resilient AI proxy with CORS allowlist, durable Postgres rate limiting,
// keyed provider failover (Gemini -> Groq -> OpenRouter -> Mistral -> Cerebras),
// and keyless free AI cascade (Kilo -> OVHcloud -> LLM7 -> Pollinations).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const RATE_LIMIT_PER_MIN = 24;
const UPSTREAM_TIMEOUT_MS = 14_000;
const KEYLESS_TIMEOUT_MS = 10_000;
const MAX_REQUEST_BYTES = 64 * 1024;
const MAX_SYSTEM_PROMPT_CHARS = 12_000;
const MAX_PROMPT_CHARS = 8_000;
const MAX_HISTORY_ITEM_CHARS = 4_000;

const GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
] as const;

const GROQ_MODELS = [
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
  'openai/gpt-oss-20b',
] as const;

const OPENROUTER_MODELS = [
  'openrouter/free',
  'google/gemma-4-26b-a4b-it:free',
] as const;

interface ChatMessage {
  role: string;
  content: string;
}

function getAllowedOrigins(): string[] {
  return (Deno.env.get('ALLOWED_ORIGINS') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function isOriginAllowed(origin: string | null): boolean {
  const allowed = getAllowedOrigins();
  if (allowed.length === 0) return true;
  if (!origin) return false;
  return allowed.includes(origin);
}

function getCorsHeaders(origin: string | null): Record<string, string> {
  const allowed = getAllowedOrigins();

  const allowOrigin =
    allowed.length === 0
      ? origin ?? '*'
      : origin && allowed.includes(origin)
        ? origin
        : allowed[0];

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers':
      'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Expose-Headers': 'X-AI-Provider',
    Vary: 'Origin',
  };
}

function getClientIp(req: Request): string {
  const cfIp = req.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return 'unknown';
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = UPSTREAM_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    // Clear once response headers arrive so streaming bodies are not cut off
    clearTimeout(timer);
  }
}

function sanitizeAndValidateResponse(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const cleaned = trimmed.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  if (!cleaned) return '';
  if (/^\s*<think\b/i.test(cleaned)) return '';

  if (
    /^\s*(?:<!doctype\s+html|<html\b|<head\b|<body\b)/i.test(cleaned) ||
    /<title>\s*(?:403|404|500|502|503|504|just a moment|attention required)/i.test(
      cleaned,
    ) ||
    /cf-error-details|attention required!\s*\|\s*cloudflare/i.test(cleaned)
  ) {
    return '';
  }

  if (cleaned.startsWith('{') && cleaned.endsWith('}')) {
    try {
      const parsed: unknown = JSON.parse(cleaned);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const obj = parsed as Record<string, unknown>;
        const hasError = obj.error !== undefined && obj.error !== null;
        const hasChoices = Array.isArray(obj.choices);
        const hasCandidates = Array.isArray(obj.candidates);
        if (hasError && !hasChoices && !hasCandidates) {
          return '';
        }
      }
    } catch {
      // Not JSON — keep checking as text
    }
  }

  if (
    /pollinations\s+legacy\s+text\s+api\s+is\s+being\s+deprecated/i.test(
      cleaned,
    ) ||
    /migrate\s+to\s+(?:our\s+new\s+service|https?:\/\/enter\.pollinations\.ai)/i.test(
      cleaned,
    )
  ) {
    return '';
  }

  if (
    cleaned.length < 320 &&
    /^(?:(?:http\s*)?\d{3}\s*[:-]?\s*)?(?:upstream error|bad gateway|service unavailable|too many requests|rate limit exceeded|forbidden|unauthorized|quota exceeded|api key required|invalid api key|queue full|model not found|internal server error)\b/i.test(
      cleaned,
    )
  ) {
    return '';
  }

  return cleaned;
}

function extractOpenAiContent(json: unknown): string {
  if (!json || typeof json !== 'object') return '';
  const record = json as {
    choices?: Array<{
      text?: unknown;
      message?: { content?: unknown };
    }>;
  };
  const firstChoice = record.choices?.[0];
  if (!firstChoice) return '';

  const content = firstChoice.message?.content;
  if (typeof content === 'string') {
    return sanitizeAndValidateResponse(content);
  }
  if (Array.isArray(content)) {
    const joined = content
      .map((part) => {
        if (part && typeof part === 'object') {
          const textVal = (part as { text?: unknown }).text;
          return typeof textVal === 'string' ? textVal : '';
        }
        return '';
      })
      .join('');
    return sanitizeAndValidateResponse(joined);
  }
  if (typeof firstChoice.text === 'string') {
    return sanitizeAndValidateResponse(firstChoice.text);
  }
  return '';
}

function sseResponse(
  body: ReadableStream<Uint8Array>,
  cors: Record<string, string>,
  providerHeader: string,
): Response {
  return new Response(body, {
    status: 200,
    headers: {
      ...cors,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-AI-Provider': providerHeader,
    },
  });
}

function sseFromText(
  text: string,
  cors: Record<string, string>,
  providerHeader: string,
): Response {
  const payload = `data: ${JSON.stringify({ text })}\n\ndata: [DONE]\n\n`;
  return new Response(payload, {
    status: 200,
    headers: {
      ...cors,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-AI-Provider': providerHeader,
    },
  });
}

async function tryStreamOpenAiProvider(
  url: string,
  apiKey: string,
  models: readonly string[],
  messages: ChatMessage[],
  providerPrefix: string,
  cors: Record<string, string>,
  extraHeaders?: Record<string, string>,
): Promise<Response | null> {
  for (const model of models) {
    try {
      const upstream = await fetchWithTimeout(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          ...extraHeaders,
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: 0.45,
          stream: true,
        }),
      });
      if (upstream.status === 401 || upstream.status === 403) {
        return null;
      }
      if (upstream.ok && upstream.body) {
        return sseResponse(upstream.body, cors, `${providerPrefix}:${model}`);
      }
    } catch {
      // try next model
    }
  }
  return null;
}

async function tryKeylessOpenAi(
  url: string,
  body: Record<string, unknown>,
  providerHeader: string,
  cors: Record<string, string>,
  extraHeaders?: Record<string, string>,
): Promise<Response | null> {
  try {
    const res = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...extraHeaders,
        },
        body: JSON.stringify(body),
      },
      KEYLESS_TIMEOUT_MS,
    );
    if (!res.ok) return null;
    const json: unknown = await res.json();
    const content = extractOpenAiContent(json);
    if (content) {
      return sseFromText(content, cors, providerHeader);
    }
  } catch {
    // try next keyless provider
  }
  return null;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin');
  const cors = getCorsHeaders(origin);

  if (req.method === 'OPTIONS') {
    if (!isOriginAllowed(origin)) {
      return new Response(JSON.stringify({ error: 'Origin not allowed' }), {
        status: 403,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }
    return new Response(null, { status: 204, headers: cors });
  }
  if (!isOriginAllowed(origin)) {
    return new Response(JSON.stringify({ error: 'Origin not allowed' }), {
      status: 403,
      headers: { ...cors, 'Content-Type': 'application/json' },
    });
  }
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...cors, 'Content-Type': 'application/json' },
    });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const requireAuth = Deno.env.get('REQUIRE_AUTH') === 'true';
  if (requireAuth) {
    const authHeader = req.headers.get('authorization') ?? '';
    const token = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '';
    if (!token || !supabaseUrl || !serviceRoleKey) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }
    const authClient = createClient(supabaseUrl, serviceRoleKey);
    const { data: userData, error: authErr } = await authClient.auth.getUser(token);
    if (authErr || !userData.user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }
  }

  // Durable Postgres-backed per-IP rate limiting (24 req/min)
  if (supabaseUrl && serviceRoleKey) {
    const admin = createClient(supabaseUrl, serviceRoleKey);
    const ip = getClientIp(req);
    const { data, error } = await admin.rpc('check_ai_rate_limit', {
      p_key: `ai:${ip}`,
      p_limit: RATE_LIMIT_PER_MIN,
      p_window_seconds: 60,
    });
    const row = Array.isArray(data) ? data[0] : data;
    if (!error && row && row.allowed === false) {
      return new Response(
        JSON.stringify({ error: 'Rate limit exceeded. Please wait a minute.' }),
        {
          status: 429,
          headers: { ...cors, 'Content-Type': 'application/json' },
        },
      );
    }
  }

  try {
    const contentLength = Number(req.headers.get('content-length') ?? '0');
    if (contentLength > MAX_REQUEST_BYTES) {
      return new Response(
        JSON.stringify({ error: 'Request payload too large (max 64 KB).' }),
        {
          status: 413,
          headers: { ...cors, 'Content-Type': 'application/json' },
        },
      );
    }

    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).byteLength > MAX_REQUEST_BYTES) {
      return new Response(
        JSON.stringify({ error: 'Request payload too large (max 64 KB).' }),
        {
          status: 413,
          headers: { ...cors, 'Content-Type': 'application/json' },
        },
      );
    }

    const body = JSON.parse(rawBody) as {
      systemPrompt?: string;
      prompt?: string;
      history?: Array<{ role: string; content: string }>;
    };

    const systemPrompt = String(body.systemPrompt ?? '').slice(
      0,
      MAX_SYSTEM_PROMPT_CHARS,
    );
    const prompt = String(body.prompt ?? '').slice(0, MAX_PROMPT_CHARS);
    const history = (body.history ?? []).slice(-10).map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: String(m.content ?? '').slice(0, MAX_HISTORY_ITEM_CHARS),
    }));

    const chatMessages: ChatMessage[] = [
      ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
      ...history,
      { role: 'user', content: prompt },
    ];

    // 1. Gemini (multi-model SSE)
    const geminiKey = Deno.env.get('GEMINI_API_KEY')?.trim();
    if (geminiKey) {
      const contents = [
        ...history.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }],
        })),
        { role: 'user', parts: [{ text: prompt }] },
      ];
      for (const model of GEMINI_MODELS) {
        try {
          const upstream = await fetchWithTimeout(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${encodeURIComponent(geminiKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                system_instruction: systemPrompt
                  ? { parts: [{ text: systemPrompt }] }
                  : undefined,
                contents,
                generationConfig: { temperature: 0.45 },
              }),
            },
          );
          if (upstream.status === 401 || upstream.status === 403) {
            break;
          }
          if (upstream.ok && upstream.body) {
            return sseResponse(upstream.body, cors, `gemini:${model}`);
          }
        } catch {
          // try next Gemini model
        }
      }
    }

    // 2. Groq (multi-model SSE)
    const groqKey = Deno.env.get('GROQ_API_KEY')?.trim();
    if (groqKey) {
      const res = await tryStreamOpenAiProvider(
        'https://api.groq.com/openai/v1/chat/completions',
        groqKey,
        GROQ_MODELS,
        chatMessages,
        'groq',
        cors,
      );
      if (res) return res;
    }

    // 3. OpenRouter (multi-model SSE)
    const openRouterKey = Deno.env.get('OPENROUTER_API_KEY')?.trim();
    if (openRouterKey) {
      const res = await tryStreamOpenAiProvider(
        'https://openrouter.ai/api/v1/chat/completions',
        openRouterKey,
        OPENROUTER_MODELS,
        chatMessages,
        'openrouter',
        cors,
        {
          'HTTP-Referer': origin ?? 'https://foliopro.app',
          'X-Title': 'FolioPro Study Assistant',
        },
      );
      if (res) return res;
    }

    // 4. Mistral (SSE)
    const mistralKey = Deno.env.get('MISTRAL_API_KEY')?.trim();
    if (mistralKey) {
      const res = await tryStreamOpenAiProvider(
        'https://api.mistral.ai/v1/chat/completions',
        mistralKey,
        ['mistral-small-latest'],
        chatMessages,
        'mistral',
        cors,
      );
      if (res) return res;
    }

    // 5. Cerebras (SSE)
    const cerebrasKey = Deno.env.get('CEREBRAS_API_KEY')?.trim();
    if (cerebrasKey) {
      const res = await tryStreamOpenAiProvider(
        'https://api.cerebras.ai/v1/chat/completions',
        cerebrasKey,
        ['llama3.1-8b'],
        chatMessages,
        'cerebras',
        cors,
      );
      if (res) return res;
    }

    // 6. Keyless Free AI Cascade (always active even if zero secrets are configured)
    const keylessAttempts: Array<() => Promise<Response | null>> = [
      () =>
        tryKeylessOpenAi(
          'https://api.kilo.ai/api/gateway/chat/completions',
          { model: 'kilo-auto/free', messages: chatMessages, stream: false },
          'kilo:kilo-auto/free',
          cors,
        ),
      () =>
        tryKeylessOpenAi(
          'https://api.kilo.ai/api/gateway/chat/completions',
          { model: 'openrouter/free', messages: chatMessages, stream: false },
          'kilo:openrouter/free',
          cors,
        ),
      () =>
        tryKeylessOpenAi(
          'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions',
          {
            model: 'Meta-Llama-3_3-70B-Instruct',
            messages: chatMessages,
            temperature: 0.45,
            max_tokens: 1500,
            stream: false,
          },
          'ovh:Meta-Llama-3_3-70B-Instruct',
          cors,
        ),
      () =>
        tryKeylessOpenAi(
          'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions',
          {
            model: 'Mistral-Small-3.2-24B-Instruct',
            messages: chatMessages,
            temperature: 0.45,
            max_tokens: 1500,
            stream: false,
          },
          'ovh:Mistral-Small-3.2-24B-Instruct',
          cors,
        ),
      () =>
        tryKeylessOpenAi(
          'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions',
          {
            model: 'gpt-oss-20b',
            messages: chatMessages,
            temperature: 0.45,
            max_tokens: 1500,
            stream: false,
          },
          'ovh:gpt-oss-20b',
          cors,
        ),
      () =>
        tryKeylessOpenAi(
          'https://api.llm7.io/v1/chat/completions',
          { model: 'default', messages: chatMessages, stream: false },
          'llm7:default',
          cors,
          { Authorization: 'Bearer unused' },
        ),
      () =>
        tryKeylessOpenAi(
          'https://api.llm7.io/v1/chat/completions',
          { model: 'fast', messages: chatMessages, stream: false },
          'llm7:fast',
          cors,
          { Authorization: 'Bearer unused' },
        ),
      () =>
        tryKeylessOpenAi(
          'https://text.pollinations.ai/openai',
          { model: 'openai', messages: chatMessages, stream: false },
          'pollinations:openai',
          cors,
        ),
      async () => {
        try {
          const compactPrompt = [
            systemPrompt.slice(0, 700),
            `Question: ${prompt}`,
            'Reply concisely in Markdown.',
          ]
            .filter(Boolean)
            .join(' ');
          const url = `https://text.pollinations.ai/${encodeURIComponent(compactPrompt.slice(0, 1200))}?model=openai`;
          const res = await fetchWithTimeout(
            url,
            { method: 'GET' },
            KEYLESS_TIMEOUT_MS,
          );
          if (!res.ok) return null;
          const content = sanitizeAndValidateResponse(await res.text());
          return content ? sseFromText(content, cors, 'pollinations:get') : null;
        } catch {
          return null;
        }
      },
    ];

    for (const attempt of keylessAttempts) {
      const result = await attempt();
      if (result) return result;
    }

    return new Response(
      JSON.stringify({
        error: 'All server-side AI providers are temporarily unavailable.',
      }),
      {
        status: 503,
        headers: { ...cors, 'Content-Type': 'application/json' },
      },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({
        error: err instanceof Error ? err.message : 'Unexpected server error',
      }),
      {
        status: 500,
        headers: { ...cors, 'Content-Type': 'application/json' },
      },
    );
  }
});
