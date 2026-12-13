jest.mock('web-vitals', () => ({ onCLS() {}, onFCP() {}, onINP() {}, onLCP() {}, onTTFB() {} }));

// jsdom (Jest 27) lacks WebCrypto and Blob#text.
Object.defineProperty(global, 'crypto', { value: require('crypto').webcrypto });
const blobText = (blob) => new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.readAsText(blob); });

const sent = [];
beforeEach(() => {
  sent.length = 0;
  jest.resetModules();
  localStorage.clear();
  sessionStorage.clear();
  navigator.sendBeacon = jest.fn((url, blob) => {
    sent.push({ url, blob });
    return true;
  });
});

const body = async (i = 0) => JSON.parse(await blobText(sent[i].blob));

test('disabled on localhost without ?track', () => {
  window.history.pushState({}, '', '/');
  const t = require('./telemetry');
  t.initTelemetry();
  t.trackPageView('/');
  t.flush();
  expect(sent).toHaveLength(0);
});

test('batches events with a stable session id when enabled', async () => {
  window.history.pushState({}, '', '/about?track');
  const t = require('./telemetry');
  t.initTelemetry();
  t.trackPageView('/about');
  t.trackPageView('/admin'); // never tracked
  t.trackHttpError('web3forms', 0, 'Failed to fetch');
  t.trackError(new Error('boom'), 'boundary');
  t.flush();
  expect(sent).toHaveLength(1);
  expect(sent[0].url).toBe('/.netlify/functions/ingest');
  const b = await body();
  expect(b.sid).toMatch(/^[0-9a-f-]{36}$/);
  expect(b.events.map((e) => e.t)).toEqual(['page_view', 'http_error', 'error']);
  expect(b.events[2].msg).toBe('boom');
  expect(sessionStorage.getItem('obs_sid')).toBe(b.sid);
});

test('?notrack opts the browser out persistently', () => {
  window.history.pushState({}, '', '/?track&notrack');
  require('./telemetry').initTelemetry();
  expect(localStorage.getItem('obs_off')).toBe(null); // ?track wins when both given
  window.history.pushState({}, '', '/?notrack');
  jest.resetModules();
  const t = require('./telemetry');
  t.initTelemetry();
  t.trackPageView('/');
  t.flush();
  expect(sent).toHaveLength(0);
  expect(localStorage.getItem('obs_off')).toBe('1');
});

test('caps errors per page', async () => {
  window.history.pushState({}, '', '/?track');
  const t = require('./telemetry');
  t.initTelemetry();
  for (let i = 0; i < 30; i++) t.trackError(new Error(`e${i}`), 'onerror');
  t.flush();
  expect((await body()).events).toHaveLength(20);
});
