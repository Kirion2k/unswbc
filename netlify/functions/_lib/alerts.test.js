const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluate, alertEmail, REMIND_MS } = require('./alerts');
const { renderReport } = require('./report');

const quiet = { site_down: [], last_check_age_min: 3, token_ok: true, errors_1h: 0, errors_hourly_baseline: 0, top_error: null, feed_5xx_15m: 0 };
const now = Date.parse('2026-12-14T00:00:00Z');

test('quiet signals fire nothing', () => {
  const r = evaluate(quiet, [], now);
  assert.deepEqual([r.fired, r.resolved, r.reminders, r.updates].map((x) => x.length), [0, 0, 0, 0]);
  assert.equal(alertEmail(r, now), null);
});

test('fires once, stays quiet while firing, reminds after a day, then resolves', () => {
  const down = { ...quiet, site_down: ['/'] };
  const first = evaluate(down, [], now);
  assert.deepEqual(first.fired.map((a) => a.rule), ['site_down']);
  const state = first.updates;

  const later = evaluate(down, state, now + 10 * 60e3);
  assert.equal(later.updates.length, 0, 'no repeat email 10 minutes later');

  const nextDay = evaluate(down, state, now + REMIND_MS);
  assert.deepEqual(nextDay.reminders.map((a) => a.rule), ['site_down']);
  assert.equal(nextDay.updates[0].since, state[0].since, 'reminder keeps the original start time');

  const recovered = evaluate(quiet, state, now + 30 * 60e3);
  assert.deepEqual(recovered.resolved.map((a) => a.rule), ['site_down']);
  assert.equal(recovered.updates[0].firing, false);
  const email = alertEmail(recovered, now + 30 * 60e3);
  assert.match(email.subject, /^✅ UNSWBC resolved: Site is down/);
  assert.match(email.text, /RESOLVED after 30 min/);
});

test('each rule triggers on its own signal', () => {
  const cases = {
    checks_stale: { last_check_age_min: 45 },
    instagram_token: { token_ok: false },
    error_spike: { errors_1h: 12, errors_hourly_baseline: 0.5, top_error: 'boom' },
    feed_failing: { feed_5xx_15m: 4 },
  };
  for (const [rule, patch] of Object.entries(cases)) {
    assert.deepEqual(evaluate({ ...quiet, ...patch }, [], now).fired.map((a) => a.rule), [rule], rule);
  }
});

test('error spike needs volume and a jump over baseline', () => {
  assert.equal(evaluate({ ...quiet, errors_1h: 4 }, [], now).fired.length, 0, 'under 5 errors');
  assert.equal(evaluate({ ...quiet, errors_1h: 20, errors_hourly_baseline: 10 }, [], now).fired.length, 0, 'normal for this site');
  assert.equal(evaluate({ ...quiet, token_ok: null, last_check_age_min: null }, [], now).fired.length, 0, 'no data is not an alert');
});

test('firing email escapes visitor-controlled text', () => {
  const r = evaluate({ ...quiet, errors_1h: 9, top_error: '<img src=x onerror=alert(1)>' }, [], now);
  const email = alertEmail(r, now);
  assert.match(email.subject, /^🔴 UNSWBC: Error spike/);
  assert.ok(!email.html.includes('<img src=x'));
  assert.ok(email.html.includes('&lt;img src=x'));
});

test('weekly report compares with the previous week and escapes content', () => {
  // now = Mon 14 Dec 2026 11:00 Sydney → this week = 7..13 Dec, previous = 30 Nov..6 Dec
  const daily = [
    { day: '2026-12-01', views: 50, visitors: 20 },
    { day: '2026-12-08', views: 60, visitors: 15 },
    { day: '2026-12-13', views: 40, visitors: 15 },
    { day: '2026-12-14', views: 999, visitors: 999 }, // today: excluded
  ];
  const { subject, html, text } = renderReport({
    overview: [{ visitors: 30, returning_visitors: 6, avg_visit_s: 95, bounce_rate: 0.4 }],
    daily,
    pages: [{ route: '/<script>', views: 10, avg_time_s: 30 }],
    sources: [{ source: 'instagram', campaign: 'o-week', visitors: 9 }],
    clicks: [],
    cities: [{ key: 'Sydney, NSW, AU', visitors: 20 }],
    devices: [{ key: 'mobile', visitors: 25 }],
    slo: [{ slo: 'availability', good: 1999, total: 2000 }],
    errors: [],
  }, { now, test: true });
  assert.equal(subject, '[Test] UNSWBC weekly report: 30 visitors (▲ 50%)');
  assert.match(text, /page views: 100/);
  assert.ok(html.includes('instagram · o-week'));
  assert.ok(html.includes('/&lt;script&gt;') && !html.includes('/<script>'));
  assert.ok(html.includes('99.95%'));
});

test('first weekly report has no comparison', () => {
  const empty = { overview: [], pages: [], sources: [], clicks: [], cities: [], devices: [], slo: [], errors: [] };
  const { subject, html } = renderReport({ ...empty, daily: [{ day: '2026-12-10', views: 5, visitors: 3 }] }, { now });
  assert.equal(subject, 'UNSWBC weekly report: 3 visitors');
  assert.ok(html.includes('no previous week to compare'));
});
