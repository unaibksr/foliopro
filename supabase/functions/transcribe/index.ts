// Supabase Edge Function: /functions/v1/transcribe
// Secure server-side proxy for Groq Whisper (whisper-large-v3-turbo) so GROQ_API_KEY
// is NEVER bundled into the client.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const RATE_LIMIT_PER_MIN = 20;
const MAX_AUDIO_BYTES = 15 * 1024 * 1024; // 15 MB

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
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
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
    if (file.size > MAX_AUDIO_BYTES) {
      return new Response(
        JSON.stringify({ error: 'Audio file exceeds 15 MB limit.' }),
        {
          status: 413,
          headers: { ...cors, 'Content-Type': 'application/json' },
        },
      );
    }
    const mime = (file.type || '').toLowerCase();
    const validMime =
      !mime ||
      mime.startsWith('audio/') ||
      mime === 'video/webm' ||
      mime === 'application/octet-stream';
    if (!validMime) {
      return new Response(
        JSON.stringify({ error: 'Unsupported audio MIME type.' }),
        {
          status: 400,
          headers: { ...cors, 'Content-Type': 'application/json' },
        },
      );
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
