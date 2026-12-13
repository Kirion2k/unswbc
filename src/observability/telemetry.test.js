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

describe('behaviour tracking', () => {
  beforeEach(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.body.innerHTML = '';
  });

  test('page view carries returning flag and UTM tags on landing only', async () => {
    localStorage.setItem('obs_seen', '1');
    window.history.pushState({}, '', '/?track&utm_source=instagram&utm_campaign=o-week');
    const t = require('./telemetry');
    t.initTelemetry();
    t.trackPageView('/');
    t.trackPageView('/sessions');
    t.flush();
    const [first, second] = (await body()).events.filter((e) => e.t === 'page_view');
    expect(first).toMatchObject({ t: 'page_view', r: '/', ret: true, utm_source: 'instagram', utm_campaign: 'o-week' });
    expect(second).toMatchObject({ t: 'page_view', r: '/sessions', ret: true });
    expect(second.utm_source).toBeUndefined();
  });

  test('first visit is not returning', async () => {
    window.history.pushState({}, '', '/?track');
    const t = require('./telemetry');
    t.initTelemetry();
    t.trackPageView('/');
    t.flush();
    expect((await body()).events[0].ret).toBe(false);
    expect(localStorage.getItem('obs_seen')).toBe('1');
  });

  test('visible time is reported for the previous page on navigation', async () => {
    window.history.pushState({}, '', '/?track');
    const now = jest.spyOn(performance, 'now').mockReturnValue(1000);
    const t = require('./telemetry');
    t.initTelemetry();
    t.trackPageView('/');
    now.mockReturnValue(31000);
    t.trackPageView('/about');
    t.flush();
    const eng = (await body()).events.find((e) => e.t === 'engagement');
    expect(eng).toMatchObject({ r: '/', v: 30000 });
    now.mockRestore();
  });

  test('clicks record label and safe href', async () => {
    window.history.pushState({}, '', '/?track');
    document.body.innerHTML = `
      <a id="discord" href="https://discord.gg/abc?x=1"><span>Join Discord</span></a>
      <a id="mail" href="mailto:someone@example.com">Email us</a>
      <button id="icon" aria-label="Open menu"></button>
      <a id="int" href="/sessions">Sessions</a>`;
    const t = require('./telemetry');
    t.initTelemetry();
    t.trackPageView('/');
    ['discord', 'mail', 'icon', 'int'].forEach((id) => {
      const el = document.getElementById(id);
      (el.querySelector('span') || el).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    t.flush();
    const clicks = (await body()).events.filter((e) => e.t === 'click');
    expect(clicks).toEqual([
      expect.objectContaining({ label: 'Join Discord', href: 'discord.gg/abc', ext: true }),
      expect.objectContaining({ label: 'Email us', href: 'mailto:' }),
      expect.objectContaining({ label: 'Open menu', href: null }),
      expect.objectContaining({ label: 'Sessions', href: '/sessions', ext: false }),
    ]);
  });
});
