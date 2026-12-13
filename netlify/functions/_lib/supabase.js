// Minimal Supabase REST client (no SDK dependency). Server-side only: uses the service-role key.

function headers() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const h = { apikey: key, 'content-type': 'application/json' };
  // Legacy service_role keys are JWTs and go in Authorization; new sb_secret_ keys only use apikey.
  if (key && key.startsWith('eyJ')) h.authorization = `Bearer ${key}`;
  return h;
}

const configured = () => Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);

/** Insert rows (or upsert on the primary key). Never throws: telemetry must not break the caller. Returns true on success. */
async function insert(table, rows, { upsert = false } = {}) {
  if (!configured()) return false;
  try {
    const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${table}`, {
      method: 'POST',
      headers: { ...headers(), prefer: upsert ? 'return=minimal,resolution=merge-duplicates' : 'return=minimal' },
      body: JSON.stringify(rows),
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) console.error(JSON.stringify({ level: 'error', msg: 'supabase insert failed', table, status: res.status, body: (await res.text()).slice(0, 300) }));
    return res.ok;
  } catch (e) {
    console.error(JSON.stringify({ level: 'error', msg: 'supabase insert failed', table, err: String(e?.message || e) }));
    return false;
  }
}

/** Call a SQL function. Throws on failure (callers turn it into a 5xx). */
async function rpc(fn, args) {
  if (!configured()) throw new Error('Supabase not configured');
  const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`rpc ${fn} failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

/** Read all rows of a small table. Throws on failure. */
async function selectAll(table) {
  if (!configured()) throw new Error('Supabase not configured');
  const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${table}?select=*`, { headers: headers(), signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`select ${table} failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

module.exports = { insert, rpc, selectAll, configured };
