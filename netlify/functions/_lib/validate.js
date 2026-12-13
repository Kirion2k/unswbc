// Trust boundary for browser telemetry: whitelist fields, cap sizes, drop anything odd.

const MAX_BODY_BYTES = 16 * 1024;
const MAX_EVENTS = 50;
const VITALS = new Set(['LCP', 'INP', 'CLS', 'FCP', 'TTFB']);
const RATINGS = new Set(['good', 'needs-improvement', 'poor']);
const ERROR_KINDS = new Set(['onerror', 'rejection', 'boundary']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const str = (v, max) => (typeof v === 'string' && v.length ? v.slice(0, max) : null);
const num = (v, min, max) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);

function clientTs(ts, now) {
  // Accept the browser's timestamp only if plausible (events are batched up to page hide).
  return num(ts, now - 24 * 3600e3, now + 5 * 60e3) !== null ? new Date(ts).toISOString() : new Date(now).toISOString();
}

function hostOf(url, siteHost) {
  try {
    const host = new URL(url).hostname;
    return host && host !== siteHost ? host.slice(0, 100) : null;
  } catch {
    return null;
  }
}

function validateEvent(e, now, siteHost) {
  if (!e || typeof e !== 'object') return null;
  const route = str(e.r, 200);
  if (!route || !route.startsWith('/')) return null;
  const base = { ts: clientTs(e.ts, now), route, name: null, value: null, rating: null, props: {}, referrer_host: null };

  switch (e.t) {
    case 'page_view': {
      const props = {};
      if (typeof e.ret === 'boolean') props.ret = e.ret;
      for (const k of ['utm_source', 'utm_medium', 'utm_campaign']) {
        const v = str(e[k], 100);
        if (v) props[k] = v.toLowerCase();
      }
      return { ...base, type: 'page_view', props, referrer_host: e.ref ? hostOf(e.ref, siteHost) : null };
    }
    case 'engagement': {
      const value = num(e.v, 0, 3600e3);
      if (!value) return null;
      return { ...base, type: 'engagement', value, props: { scroll: num(e.scroll, 0, 100) ?? 0 } };
    }
    case 'click': {
      const label = str(e.label, 100);
      if (!label) return null;
      return { ...base, type: 'click', name: label, props: { href: str(e.href, 300), ext: e.ext === true } };
    }
    case 'web_vital': {
      const value = num(e.v, 0, 600000);
      if (!VITALS.has(e.n) || value === null) return null;
      return { ...base, type: 'web_vital', name: e.n, value, rating: RATINGS.has(e.rating) ? e.rating : null };
    }
    case 'error': {
      const message = str(e.msg, 300);
      if (!message) return null;
      return {
        ...base,
        type: 'error',
        name: message,
        props: {
          kind: ERROR_KINDS.has(e.kind) ? e.kind : null,
          src: str(e.src, 300),
          line: num(e.line, 0, 1e7),
          col: num(e.col, 0, 1e7),
          stack: str(e.stack, 2000),
        },
      };
    }
    case 'http_error': {
      const target = str(e.target, 100);
      const status = num(e.status, 0, 599);
      if (!target || status === null) return null;
      return { ...base, type: 'http_error', name: target, value: status, props: { msg: str(e.msg, 300) } };
    }
    default:
      return null;
  }
}

/** Returns { rows } with valid events (may be empty), or { error } if the batch itself is malformed. */
function validateBatch(raw, { now = Date.now(), siteHost = '' } = {}) {
  if (typeof raw !== 'string' || raw.length > MAX_BODY_BYTES) return { error: 'body too large or missing' };
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return { error: 'invalid json' };
  }
  if (!body || !UUID_RE.test(body.sid) || !Array.isArray(body.events)) return { error: 'invalid batch' };
  if (body.events.length > MAX_EVENTS) return { error: 'too many events' };
  const rows = body.events
    .map((e) => validateEvent(e, now, siteHost))
    .filter(Boolean)
    .map((row) => ({ session_id: body.sid.toLowerCase(), ...row }));
  return { rows };
}

module.exports = { validateBatch, MAX_BODY_BYTES };
