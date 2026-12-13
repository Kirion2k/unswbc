/**
 * Netlify Scheduled Function (every 5 min, see netlify.toml): synthetic uptime checks.
 * Records status + latency for key pages, and whether the Instagram token still works.
 *
 * Required env vars: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY. Uses Netlify's built-in URL.
 * The instagram-feed function itself is NOT probed: it makes several Instagram API calls
 * per run and would burn rate limit. Its health comes from real traffic (function_invocations).
 */
const { insert } = require('./_lib/supabase');
const { withObs } = require('./_lib/obs');

const PAGES = ['/', '/sessions'];

async function probe(target, url) {
  const start = Date.now();
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10000), headers: { 'user-agent': 'unswbc-uptime-check' } });
    return { source: 'netlify', target, status: res.status, latency_ms: Date.now() - start, ok: res.ok, error: res.ok ? null : `http_${res.status}` };
  } catch (e) {
    return { source: 'netlify', target, status: null, latency_ms: Date.now() - start, ok: false, error: String(e?.message || e).slice(0, 300) };
  }
}

async function run() {
  const base = process.env.URL;
  const checks = PAGES.map((path) => probe(path, base + path));
  const token = process.env.INSTAGRAM_ACCESS_TOKEN;
  if (token) checks.push(probe('instagram-token', `https://graph.instagram.com/me?fields=id&access_token=${encodeURIComponent(token)}`));

  const rows = await Promise.all(checks);
  console.log(JSON.stringify({ level: rows.every((r) => r.ok) ? 'info' : 'warn', fn: 'uptime-check', rows }));
  await insert('uptime_checks', rows);
  return { statusCode: 200, body: '' };
}

exports.handler = withObs('uptime-check', run);
