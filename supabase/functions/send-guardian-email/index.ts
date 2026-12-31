// send-guardian-email: lets a school admin email the parents/guardians of their school,
// a class or one learner, through Resend. The service role key and the Resend key never
// leave the server.

import { createClient } from '@supabase/supabase-js';
import { readMaxRecipients, sendGuardianEmail } from './handler.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false, autoRefreshToken: false } }
);

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed.' });

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return json(401, { error: 'Please sign in again.' });

  try {
    const input = await req.json().catch(() => null);
    // Read on every request, so changing a secret (e.g. EMAIL_FROM at launch) needs no redeploy.
    const config = {
      resendApiKey: Deno.env.get('RESEND_API_KEY'),
      emailFrom: Deno.env.get('EMAIL_FROM'),
      maxRecipients: readMaxRecipients(Deno.env.get('MAX_RECIPIENTS')),
    };
    const { status, body } = await sendGuardianEmail({ admin, fetch, config }, token, input);
    return json(status, body);
  } catch (err) {
    console.error('send-guardian-email failed:', err instanceof Error ? err.message : 'unknown');
    return json(500, { error: 'Could not send the message.' });
  }
});
