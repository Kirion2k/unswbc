/**
 * Netlify Function: read-only query API for the /admin observability dashboard.
 *
 * Required env vars: ADMIN_TOKEN, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 * GET ?hours=168 with `Authorization: Bearer <ADMIN_TOKEN>` → every dashboard panel in one response.
 * POST ?action=test-email → sends the weekly report now, marked [Test] (needs RESEND_API_KEY, ALERT_EMAIL_TO).
 * Only whitelisted SQL functions are callable (see supabase/migrations/001_observability.sql).
 */
const crypto = require('crypto');
const { rpc } = require('./_lib/supabase');
const { buildWeeklyReport } = require('./_lib/report');
const { sendEmail } = require('./_lib/email');

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
const reply = (statusCode, body) => ({ statusCode, headers: JSON_HEADERS, body: JSON.stringify(body) });

function authorized(header, token) {
  const given = (header || '').replace(/^Bearer\s+/i, '');
  // Hash both sides so timingSafeEqual gets equal-length buffers.
  const h = (s) => crypto.createHash('sha256').update(s).digest();
  return given.length > 0 && crypto.timingSafeEqual(h(given), h(token));
}

// Visit log (?view=visits). Every filter is whitelisted or length-capped; SQL receives them as parameters.
const SORTS = new Set(['recent', 'longest', 'pages', 'clicks']);
const DEVICES = new Set(['mobile', 'tablet', 'desktop']);
const VISITORS = new Set(['new', 'returning']);

async function visits(q, hours) {
  const text = (v, max) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null);
  const int = (v, def, max) => (/^\d+$/.test(v || '') ? Math.min(Number(v), max) : def);
  const args = {
    p_hours: hours,
    p_sort: SORTS.has(q.sort) ? q.sort : 'recent',
    p_device: DEVICES.has(q.device) ? q.device : null,
    p_country: /^[A-Z]{2}$/.test(q.country || '') ? q.country : null,
    p_visitor: VISITORS.has(q.visitor) ? q.visitor : null,
    p_page: text(q.page, 200),
    p_source: text(q.source, 100),
    p_errors: q.errors === 'yes' ? true : q.errors === 'no' ? false : null,
    p_limit: int(q.limit, 50, 100),
    p_offset: int(q.offset, 0, 100000),
  };
  try {
    const rows = await rpc('obs_visits', args);
    return reply(200, { total: rows[0]?.total ?? 0, rows });
  } catch (e) {
    console.error(JSON.stringify({ level: 'error', fn: 'stats', panel: 'visits', err: String(e?.message || e) }));
    return reply(502, { error: 'visits query failed' });
  }
}

exports.handler = async function handler(event) {
  const token = process.env.ADMIN_TOKEN;
  if (!token) return reply(501, { error: 'ADMIN_TOKEN not configured' });
  if (!authorized(event.headers.authorization, token)) return reply(401, { error: 'unauthorized' });

  const hours = Number(event.queryStringParameters?.hours || 168);
  if (!Number.isInteger(hours) || hours < 1 || hours > 2160) return reply(400, { error: 'hours must be 1..2160' });

  if (event.httpMethod === 'POST') {
    if (event.queryStringParameters?.action !== 'test-email') return reply(400, { error: 'unknown action' });
    try {
      const { id } = await sendEmail(await buildWeeklyReport({ test: true }));
      return reply(200, { sent: true, id, to: process.env.ALERT_EMAIL_TO });
    } catch (e) {
      console.error(JSON.stringify({ level: 'error', fn: 'stats', action: 'test-email', err: String(e?.message || e) }));
      return reply(502, { error: String(e?.message || e) });
    }
  }

  if (event.queryStringParameters?.view === 'visits') return visits(event.queryStringParameters, hours);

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
    // All time (daily_rollup + not-yet-rolled-up raw days); independent of ?hours
    alltime: ['obs_alltime', {}],
    alltimeDaily: ['obs_alltime_daily', {}],
    alltimePages: ['obs_alltime_pages', {}],
    // Health
    vitals: ['obs_vitals', p],
    errors: ['obs_errors', p],
    uptime: ['obs_uptime', p],
    latency: ['obs_latency', p],
    functions: ['obs_functions', p],
    slo: ['obs_slo', p],
  };

  // Panels fail independently: one missing SQL function (e.g. a migration not yet run) must not blank the dashboard.
  const failed = [];
  const entries = await Promise.all(
    Object.entries(panels).map(async ([k, [fn, args]]) => {
      try {
        return [k, await rpc(fn, args)];
      } catch (e) {
        console.error(JSON.stringify({ level: 'error', fn: 'stats', panel: k, err: String(e?.message || e) }));
        failed.push(k);
        return [k, []];
      }
    })
  );
  if (failed.length === entries.length) return reply(502, { error: 'query failed' });
  return reply(200, { hours, generatedAt: new Date().toISOString(), failed, ...Object.fromEntries(entries) });
};
