// First-party telemetry → netlify/functions/ingest.js: page views, visible time on page, scroll depth,
// link/button clicks, Core Web Vitals and errors.
// Cookieless: a random per-tab session id lives in sessionStorage; localStorage holds only a
// "visited before" flag (no identifier) for new-vs-returning counts. Disabled on localhost
// (add ?track to test locally) and for automation. Visit any page with ?notrack once to
// exclude this browser permanently (?track clears it).
import { onCLS, onFCP, onINP, onLCP, onTTFB } from 'web-vitals';

const ENDPOINT = '/.netlify/functions/ingest';
const MAX_BATCH = 50;
const MAX_ERRORS_PER_PAGE = 20; // stops a render loop from flooding the pipeline

let enabled = false;
let queue = [];
let timer = null;
let firstView = true;
let errorCount = 0;
let memorySid = null;
let returning;
let utm = {};
let page = null; // current page: { r, ms, since, scroll }

function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function sessionId() {
  try {
    let id = sessionStorage.getItem('obs_sid');
    if (!id) sessionStorage.setItem('obs_sid', (id = uuid()));
    return id;
  } catch {
    return (memorySid ||= uuid());
  }
}

export function flush() {
  if (timer) clearTimeout(timer);
  timer = null;
  while (queue.length) {
    const body = JSON.stringify({ sid: sessionId(), events: queue.splice(0, MAX_BATCH) });
    // text/plain keeps sendBeacon a "simple" request (no CORS preflight).
    const sent = navigator.sendBeacon?.(ENDPOINT, new Blob([body], { type: 'text/plain' }));
    if (!sent) fetch(ENDPOINT, { method: 'POST', body, keepalive: true }).catch(() => {});
  }
}

function push(event) {
  if (!enabled) return;
  queue.push({ ...event, ts: Date.now() });
  if (queue.length >= MAX_BATCH) flush();
  else if (!timer) timer = setTimeout(flush, 5000);
}

// Visible time only (pauses while the tab is hidden). shortcut: no idle detection, so a visible
// but untouched tab keeps counting (as GA4 does); add an inactivity timeout if averages look inflated.
function endPage() {
  if (!page) return;
  if (page.since != null) page.ms += performance.now() - page.since;
  page.since = null;
  if (page.ms >= 500) push({ t: 'engagement', r: page.r, v: Math.round(Math.min(page.ms, 3600e3)), scroll: page.scroll });
  page.ms = 0;
}

let scrollQueued = false;
function measureScroll() {
  scrollQueued = false;
  if (!page) return;
  const max = document.documentElement.scrollHeight - window.innerHeight;
  const pct = max <= 0 ? 100 : Math.round((window.scrollY / max) * 100);
  page.scroll = Math.max(page.scroll, Math.min(100, Math.max(0, pct)));
}

export function trackPageView(path) {
  if (!enabled) return;
  endPage();
  page = null;
  if (path.startsWith('/admin')) return;
  page = { r: path, ms: 0, since: document.visibilityState === 'visible' ? performance.now() : null, scroll: 0 };
  setTimeout(measureScroll, 1000); // short pages never fire scroll events
  push({ t: 'page_view', r: path, ret: returning, ...(firstView ? { ref: document.referrer || undefined, ...utm } : {}) });
  firstView = false;
}

function trackClick(e) {
  const el = e.target.closest?.('a[href], button, [role="button"]');
  if (!el || !page) return;
  let href = null;
  let ext = false;
  const raw = el.getAttribute('href');
  if (raw) {
    try {
      const u = new URL(raw, window.location.href);
      ext = u.host !== window.location.host;
      // Keep mailto:/tel: as the scheme only, so addresses and numbers are never collected.
      href = !u.protocol.startsWith('http') ? u.protocol : ext ? u.host + u.pathname : u.pathname;
    } catch {
      /* unparsable href */
    }
  }
  const text = (el.getAttribute('aria-label') || el.innerText || el.textContent || el.title || '').replace(/\s+/g, ' ').trim();
  const label = (text || href || '').slice(0, 100);
  if (label) push({ t: 'click', r: page.r, label, href, ext });
}

function visitorIsReturning() {
  try {
    let ret = sessionStorage.getItem('obs_ret');
    if (ret === null) {
      ret = localStorage.getItem('obs_seen') === '1' ? '1' : '0';
      sessionStorage.setItem('obs_ret', ret);
      localStorage.setItem('obs_seen', '1');
    }
    return ret === '1';
  } catch {
    return undefined;
  }
}

export function trackError(error, kind, extra = {}) {
  const msg = error?.message || String(error ?? 'Unknown error');
  if (msg === 'Script error.' || ++errorCount > MAX_ERRORS_PER_PAGE) return; // opaque cross-origin errors carry no info
  push({ t: 'error', r: window.location.pathname, msg, kind, stack: error?.stack, ...extra });
}

export function trackHttpError(target, status, msg) {
  push({ t: 'http_error', r: window.location.pathname, target, status, msg });
}

function optedOut() {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.has('notrack')) localStorage.setItem('obs_off', '1');
    if (params.has('track')) localStorage.removeItem('obs_off');
    return localStorage.getItem('obs_off') === '1';
  } catch {
    return false;
  }
}

export function initTelemetry() {
  const local = ['localhost', '127.0.0.1'].includes(window.location.hostname);
  const forced = new URLSearchParams(window.location.search).has('track');
  enabled = !navigator.webdriver && !optedOut() && (!local || forced);
  if (!enabled) return;

  returning = visitorIsReturning();
  const params = new URLSearchParams(window.location.search);
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign']) if (params.get(k)) utm[k] = params.get(k);

  // Vitals describe the page load, so attribute them to the landing route, not the current SPA route.
  const landing = window.location.pathname;
  const vital = (m) => push({ t: 'web_vital', r: landing, n: m.name, v: m.value, rating: m.rating });
  onLCP(vital);
  onINP(vital);
  onCLS(vital);
  onFCP(vital);
  onTTFB(vital);

  window.addEventListener('error', (e) =>
    trackError(e.error || e.message, 'onerror', { src: e.filename, line: e.lineno, col: e.colno })
  );
  window.addEventListener('unhandledrejection', (e) => trackError(e.reason, 'rejection'));

  document.addEventListener('click', trackClick, true);
  window.addEventListener('scroll', () => {
    if (!scrollQueued) {
      scrollQueued = true;
      requestAnimationFrame(measureScroll);
    }
  }, { passive: true });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      endPage();
      flush();
    } else if (page) {
      page.since = performance.now();
    }
  });
  window.addEventListener('pagehide', () => {
    endPage();
    flush();
  });
}
