/**
 * Netlify Function: read-only query API for the /admin observability dashboard.
 *
 * Required env vars: ADMIN_TOKEN, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 * GET ?hours=168 with `Authorization: Bearer <ADMIN_TOKEN>` → every dashboard panel in one response.
 * Only whitelisted SQL functions are callable (see supabase/migrations/001_observability.sql).
 */
const crypto = require('crypto');
const { rpc } = require('./_lib/supabase');

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
const reply = (statusCode, body) => ({ statusCode, headers: JSON_HEADERS, body: JSON.stringify(body) });

function authorized(header, token) {
  const given = (header || '').replace(/^Bearer\s+/i, '');
  // Hash both sides so timingSafeEqual gets equal-length buffers.
  const h = (s) => crypto.createHash('sha256').update(s).digest();
  return given.length > 0 && crypto.timingSafeEqual(h(given), h(token));
}

exports.handler = async function handler(event) {
  const token = process.env.ADMIN_TOKEN;
  if (!token) return reply(501, { error: 'ADMIN_TOKEN not configured' });
  if (!authorized(event.headers.authorization, token)) return reply(401, { error: 'unauthorized' });

  const hours = Number(event.queryStringParameters?.hours || 168);
  if (!Number.isInteger(hours) || hours < 1 || hours > 2160) return reply(400, { error: 'hours must be 1..2160' });

  const p = { p_hours: hours };
  const dim = (d) => ['obs_breakdown', { ...p, p_dim: d }];
  const panels = {
    // Behaviour
    overview: ['obs_overview', p],
    traffic: ['obs_traffic', p],
    pages: ['obs_pages', p],
    sources: ['obs_sources', p],
    clicks: ['obs_clicks', p],
    flows: ['obs_flows', p],
    durations: ['obs_durations', p],
    heatmap: ['obs_heatmap', p],
    cities: dim('city'),
    countries: dim('country'),
    devices: dim('device'),
    os: dim('os'),
    browsers: dim('browser'),
    // Health
    vitals: ['obs_vitals', p],
    errors: ['obs_errors', p],
    uptime: ['obs_uptime', p],
    latency: ['obs_latency', p],
    functions: ['obs_functions', p],
    slo: ['obs_slo', p],
  };

  try {
    const entries = await Promise.all(Object.entries(panels).map(async ([k, [fn, args]]) => [k, await rpc(fn, args)]));
    return reply(200, { hours, generatedAt: new Date().toISOString(), ...Object.fromEntries(entries) });
  } catch (e) {
    console.error(JSON.stringify({ level: 'error', fn: 'stats', err: String(e?.message || e) }));
    return reply(502, { error: 'query failed' });
  }
};
