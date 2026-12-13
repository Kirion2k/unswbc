// First-party telemetry: page views, Core Web Vitals and errors → netlify/functions/ingest.js.
// Cookieless: a random per-tab session id lives in sessionStorage. Disabled on localhost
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

export function trackPageView(path) {
  if (path.startsWith('/admin')) return;
  push({ t: 'page_view', r: path, ref: firstView ? document.referrer || undefined : undefined });
  firstView = false;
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

  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush());
  window.addEventListener('pagehide', flush);
}
