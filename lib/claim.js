// Asks the database, as the signed-in person, whether they have any paid reads left today.
// Returns null when allowed, or the response to send back.
export const reply = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function refused(request, fn, enough) {
  const env = process.env, auth = request.headers.get('authorization') || '';
  if (!/^Bearer \S+$/.test(auth)) return reply(401, { error: 'Sign in first.' });
  const base = env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL, key = env.SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const r = await fetch(`${base}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: key, Authorization: auth, 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(8000) });
  if (r.status === 401 || r.status === 403) return reply(401, { error: 'Sign in again first.' });
  if (!r.ok) throw new Error(`${fn} answered ${r.status}`);
  return await r.json() === true ? null : reply(429, { error: enough });
}
