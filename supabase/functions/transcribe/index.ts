// Supabase Edge Function: /functions/v1/transcribe
// Secure server-side proxy for Groq Whisper (whisper-large-v3-turbo) so GROQ_API_KEY
// is NEVER bundled into the client.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const RATE_LIMIT_PER_MIN = 20;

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

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (supabaseUrl && serviceRoleKey) {
    const admin = createClient(supabaseUrl, serviceRoleKey);
    const ip = getClientIp(req);
    const { data, error } = await admin.rpc('check_ai_rate_limit', {
      p_key: `transcribe:${ip}`,
      p_limit: RATE_LIMIT_PER_MIN,
      p_window_seconds: 60,
    });
    const row = Array.isArray(data) ? data[0] : data;
    if (!error && row && row.allowed === false) {
      return new Response(
        JSON.stringify({ error: 'Transcription rate limit exceeded.' }),
        {
          status: 429,
          headers: { ...cors, 'Content-Type': 'application/json' },
        },
      );
    }
  }

  const groqKey = Deno.env.get('GROQ_API_KEY');
  if (!groqKey) {
    return new Response(
      JSON.stringify({ error: 'GROQ_API_KEY secret is not configured.' }),
      {
        status: 503,
        headers: { ...cors, 'Content-Type': 'application/json' },
      },
    );
  }

  try {
    const incomingForm = await req.formData();
    const file = incomingForm.get('file');
    if (!(file instanceof File)) {
      return new Response(JSON.stringify({ error: 'Missing audio file' }), {
        status: 400,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    const forwardForm = new FormData();
    forwardForm.append('file', file, file.name || 'voice.webm');
    forwardForm.append('model', 'whisper-large-v3-turbo');

    const upstream = await fetch(
      'https://api.groq.com/openai/v1/audio/transcriptions',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${groqKey}`,
        },
        body: forwardForm,
      },
    );

    const payload = await upstream.text();
    return new Response(payload, {
      status: upstream.status,
      headers: { ...cors, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({
        error: err instanceof Error ? err.message : 'Transcription error',
      }),
      {
        status: 500,
        headers: { ...cors, 'Content-Type': 'application/json' },
      },
    );
  }
});
