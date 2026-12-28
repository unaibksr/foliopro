// Supabase Edge Function: /functions/v1/ai-helper
// Streams Gemini 2.5 Flash SSE responses with CORS allowlist & durable Postgres rate limiting.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const RATE_LIMIT_PER_MIN = 24;

function getCorsHeaders(origin: string | null): Record<string, string> {
  const allowed = (Deno.env.get('ALLOWED_ORIGINS') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const allowOrigin =
    allowed.length === 0
      ? origin ?? '*'
      : origin && allowed.includes(origin)
        ? origin
        : allowed[0];

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

function getClientIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return req.headers.get('cf-connecting-ip') ?? 'unknown';
}

Deno.serve(async (req: Request) => {
  const cors = getCorsHeaders(req.headers.get('origin'));

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...cors, 'Content-Type': 'application/json' },
    });
  }

  // Durable Postgres-backed per-IP rate limiting (24 req/min)
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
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

  const geminiKey = Deno.env.get('GEMINI_API_KEY');
  if (!geminiKey) {
    return new Response(
      JSON.stringify({ error: 'GEMINI_API_KEY secret is not configured.' }),
      {
        status: 503,
        headers: { ...cors, 'Content-Type': 'application/json' },
      },
    );
  }

  try {
    const body = (await req.json()) as {
      systemPrompt?: string;
      prompt?: string;
      history?: Array<{ role: string; content: string }>;
    };

    const contents = [
      ...(body.history ?? []).slice(-10).map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: String(m.content ?? '') }],
      })),
      { role: 'user', parts: [{ text: String(body.prompt ?? '') }] },
    ];

    const upstream = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse&key=${encodeURIComponent(geminiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system_instruction: body.systemPrompt
            ? { parts: [{ text: body.systemPrompt }] }
            : undefined,
          contents,
          generationConfig: { temperature: 0.45 },
        }),
      },
    );

    if (!upstream.ok || !upstream.body) {
      return new Response(
        JSON.stringify({ error: `Upstream Gemini error (${upstream.status})` }),
        {
          status: 502,
          headers: { ...cors, 'Content-Type': 'application/json' },
        },
      );
    }

    return new Response(upstream.body, {
      status: 200,
      headers: {
        ...cors,
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
      },
    });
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
