/**
 * Netlify Function: browser telemetry ingest (page views, web vitals, errors).
 * Called via navigator.sendBeacon from src/observability/telemetry.js.
 *
 * Required env vars: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 * Privacy: the client IP is never read or stored; city/region/country come from Netlify's geo header.
 */
const { validateBatch } = require('./_lib/validate');
const { insert } = require('./_lib/supabase');
const ua = require('./_lib/ua');

const NO_CONTENT = { statusCode: 204, headers: { 'cache-control': 'no-store' }, body: '' };
const bad = (statusCode, error) => ({ statusCode, headers: { 'cache-control': 'no-store' }, body: error });

// Netlify's IP-derived location (city-level at best). The IP itself is never stored.
function geo(headers) {
  let g = {};
  try {
    g = JSON.parse(Buffer.from(headers['x-nf-geo'] || '', 'base64').toString()) || {};
  } catch {
    /* header missing outside Netlify */
  }
  const cut = (v, n) => (typeof v === 'string' && v ? v.slice(0, n) : null);
  return {
    country: cut(g.country?.code || headers['x-country'], 2),
    region: cut(g.subdivision?.code, 10),
    city: cut(g.city, 80),
  };
}

function originHost(origin) {
  try {
    return new URL(origin).host;
  } catch {
    return null;
  }
}

// shortcut: no per-client rate limit (would need a shared store); add one if spam shows up in the events table.
exports.handler = async function handler(event) {
  if (event.httpMethod !== 'POST') return bad(405, 'method not allowed');

  const { headers } = event;
  const host = headers.host || '';
  if (headers.origin && originHost(headers.origin) !== host) return bad(403, 'forbidden');

  const userAgent = headers['user-agent'] || '';
  if (ua.isBot(userAgent)) return NO_CONTENT;

  const raw = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString() : event.body;
  const { rows, error } = validateBatch(raw, { siteHost: host.split(':')[0] });
  if (error) return bad(400, error);
  if (!rows.length) return NO_CONTENT;

  const enrich = { ...geo(headers), device: ua.device(userAgent), browser: ua.browser(userAgent), os: ua.os(userAgent) };
  await insert('events', rows.map((r) => ({ ...r, ...enrich })));
  return NO_CONTENT;
};
