const test = require('node:test');
const assert = require('node:assert/strict');
const { validateBatch } = require('./validate');
const { isBot, device, browser, os } = require('./ua');

const sid = '123e4567-e89b-42d3-a456-426614174000';
const now = Date.parse('2026-12-13T00:00:00Z');
const run = (body) => validateBatch(JSON.stringify(body), { now, siteHost: 'unswbc.example' });

test('accepts each event type', () => {
  const { rows } = run({
    sid,
    events: [
      { t: 'page_view', r: '/', ref: 'https://google.com/search?q=x', ts: now - 1000 },
      { t: 'web_vital', r: '/', n: 'LCP', v: 1800, rating: 'good' },
      { t: 'error', r: '/about', msg: 'boom', kind: 'onerror', line: 3 },
      { t: 'http_error', r: '/contact', target: 'web3forms', status: 0, msg: 'Failed to fetch' },
    ],
  });
  assert.equal(rows.length, 4);
  assert.equal(rows[0].referrer_host, 'google.com');
  assert.equal(rows[0].ts, new Date(now - 1000).toISOString());
  assert.equal(rows[1].value, 1800);
  assert.equal(rows[2].props.kind, 'onerror');
  assert.equal(rows[3].value, 0);
  assert.ok(rows.every((r) => r.session_id === sid));
});

test('drops invalid events but keeps the valid ones', () => {
  const { rows } = run({
    sid,
    events: [
      { t: 'page_view', r: 'no-slash' },
      { t: 'web_vital', r: '/', n: 'FID', v: 10 },
      { t: 'web_vital', r: '/', n: 'LCP', v: -1 },
      { t: 'web_vital', r: '/', n: 'LCP', v: 'fast' },
      { t: 'error', r: '/' },
      { t: 'http_error', r: '/', target: 'x', status: 9999 },
      { t: 'sql', r: '/' },
      null,
      { t: 'page_view', r: '/ok' },
    ],
  });
  assert.deepEqual(rows.map((r) => r.route), ['/ok']);
});

test('ignores same-site referrer, clamps implausible timestamps, truncates strings', () => {
  const { rows } = run({
    sid,
    events: [
      { t: 'page_view', r: '/', ref: 'https://unswbc.example/about', ts: 0 },
      { t: 'error', r: '/', msg: 'x'.repeat(5000), stack: 'y'.repeat(5000) },
    ],
  });
  assert.equal(rows[0].referrer_host, null);
  assert.equal(rows[0].ts, new Date(now).toISOString());
  assert.equal(rows[1].name.length, 300);
  assert.equal(rows[1].props.stack.length, 2000);
});

test('rejects malformed batches', () => {
  assert.ok(validateBatch('not json').error);
  assert.ok(validateBatch(undefined).error);
  assert.ok(validateBatch('x'.repeat(17 * 1024)).error);
  assert.ok(run({ sid: 'abc', events: [] }).error);
  assert.ok(run({ sid, events: 'nope' }).error);
  assert.ok(run({ sid, events: Array(51).fill({ t: 'page_view', r: '/' }) }).error);
});

test('ua classification', () => {
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1';
  assert.equal(device(iphone), 'mobile');
  assert.equal(browser(iphone), 'Safari');
  assert.equal(browser('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/120 Safari/537.36 Edg/120'), 'Edge');
  assert.ok(isBot('Googlebot/2.1'));
  assert.ok(isBot(''));
  assert.ok(!isBot(iphone));
});

test('behaviour events: engagement, click, page_view extras', () => {
  const { rows } = run({
    sid,
    events: [
      { t: 'page_view', r: '/', ret: true, utm_source: 'Instagram', utm_campaign: 'o-week', utm_medium: 42 },
      { t: 'engagement', r: '/', v: 45000, scroll: 80 },
      { t: 'engagement', r: '/', v: 0 },
      { t: 'engagement', r: '/', v: 5e6 },
      { t: 'engagement', r: '/', v: 1000, scroll: 500 },
      { t: 'click', r: '/', label: 'Join Discord', href: 'https://discord.gg/x', ext: true },
      { t: 'click', r: '/', href: '/x' },
    ],
  });
  assert.deepEqual(rows[0].props, { ret: true, utm_source: 'instagram', utm_campaign: 'o-week' });
  assert.equal(rows[1].value, 45000);
  assert.equal(rows[1].props.scroll, 80);
  assert.equal(rows[2].props.scroll, 0); // out-of-range scroll clamps to 0, event kept
  assert.equal(rows[3].name, 'Join Discord');
  assert.equal(rows[3].props.ext, true);
  assert.equal(rows.length, 4);
});

test('os classification', () => {
  assert.equal(os('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'), 'iOS');
  assert.equal(os('Mozilla/5.0 (Linux; Android 14; Pixel 8)'), 'Android');
  assert.equal(os('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'Windows');
  assert.equal(os('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), 'macOS');
});
