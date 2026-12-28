/*
 * Supabase Edge Function entry (Deno). scripts/build-function.js puts engine.js, state.js and
 * handler.js before this file to make supabase/functions/btw-target/index.ts: one file you can
 * paste into the Supabase dashboard editor. Turn OFF "Verify JWT" for this function: it checks the
 * BTW Training session itself.
 *
 * Secrets (Supabase → Edge Functions → Secrets), shared with btw-api:
 *   SYNC_TOKEN      required for the daily sales job. 16+ random characters; the same value goes
 *                   into the GitHub repository secret SYNC_TOKEN.
 *   SESSION_SECRET  only if BTW Training uses one; otherwise the service key signs sessions for both.
 *   ALLOWED_ORIGIN  optional, e.g. https://btw-sa.github.io
 * SUPABASE_URL and the service key are provided by Supabase automatically.
 */
const envGet = k => (Deno.env.get(k) || '').trim();
function serviceKey() {
  try {
    const all = JSON.parse(envGet('SUPABASE_SECRET_KEYS') || '{}');
    const k = all.default || Object.values(all)[0];
    if (k) return String(k);
  } catch (e) { /* not set */ }
  return envGet('SUPABASE_SERVICE_ROLE_KEY') || envGet('SUPABASE_SECRET_KEY');
}
const SERVICE_KEY = serviceKey();
const adapters = BtwTargetServer.supabaseAdapters(envGet('SUPABASE_URL'), SERVICE_KEY);
const server = BtwTargetServer.createServer({
  ...adapters,
  env: { SESSION_SECRET: envGet('SESSION_SECRET'), SERVICE_KEY, SYNC_TOKEN: envGet('SYNC_TOKEN') },
  log: (...a) => console.log('[btw-target]', ...a)
});
const ALLOWED = envGet('ALLOWED_ORIGIN').split(',').map(s => s.trim().replace(/\/+$/, '')).filter(Boolean);

Deno.serve(async req => {
  const origin = req.headers.get('origin') || '';
  const allow = !ALLOWED.length ? '*' : (ALLOWED.includes(origin) ? origin : ALLOWED[0]);
  const cors = {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'apikey, authorization, content-type, x-client-info, x-btw-session, x-btw-sync',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  };
  const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return reply(405, { error: { code: 'invalid', message: 'Use POST.' } });
  if (ALLOWED.length && origin && !ALLOWED.includes(origin)) return reply(403, { error: { code: 'forbidden_origin', message: 'This website may not use this server.' } });
  let body;
  try {
    const text = await req.text();
    if (text.length > 4 * 1024 * 1024) return reply(413, { error: { code: 'invalid', message: 'Request too large.' } });
    body = JSON.parse(text || '{}');
  } catch (e) { return reply(400, { error: { code: 'invalid', message: 'Send JSON.' } }); }
  const out = await server.handle({ body, session: req.headers.get('x-btw-session'), sync: req.headers.get('x-btw-sync') });
  return reply(out.status, out.body);
});
