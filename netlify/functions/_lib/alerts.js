// Alert rules + state transitions. Pure functions, so they are unit-tested (alerts.test.js).
const { layout, esc } = require('./email');

const REMIND_MS = 24 * 3600e3; // re-email a still-firing alert once a day, not every 5 minutes

const RULES = [
  {
    rule: 'site_down',
    title: 'Site is down',
    check: (s) => (s.site_down?.length ? `These pages failed two checks in a row: ${s.site_down.join(', ')}` : null),
  },
  {
    rule: 'checks_stale',
    title: 'Uptime checks stopped',
    check: (s) =>
      s.last_check_age_min != null && Number(s.last_check_age_min) > 20
        ? `No uptime check has been recorded for ${Math.round(s.last_check_age_min)} minutes. The uptime-check function or Supabase may be broken.`
        : null,
  },
  {
    rule: 'instagram_token',
    title: 'Instagram token failing',
    check: (s) => (s.token_ok === false ? 'Instagram rejected the access token. Reconnect the club account.' : null),
  },
  {
    rule: 'error_spike',
    title: 'Error spike',
    check: (s) => {
      const baseline = Math.max(Number(s.errors_hourly_baseline) || 0, 1);
      return s.errors_1h >= 5 && s.errors_1h > 3 * baseline
        ? `${s.errors_1h} errors in the last hour (usually about ${baseline.toFixed(1)} an hour). Most common: ${s.top_error || 'unknown'}`
        : null;
    },
  },
  {
    rule: 'feed_failing',
    title: 'Instagram feed failing',
    check: (s) => (s.feed_5xx_15m >= 3 ? `instagram-feed returned a server error ${s.feed_5xx_15m} times in 15 minutes.` : null),
  },
];

/**
 * Compare current signals with stored state. Returns what to email and the rows to upsert.
 * prev: rows from the alerts table. now: ms timestamp.
 */
function evaluate(signals, prev, now = Date.now()) {
  const byRule = Object.fromEntries(prev.map((r) => [r.rule, r]));
  const out = { fired: [], reminders: [], resolved: [], updates: [] };
  const iso = new Date(now).toISOString();
  for (const r of RULES) {
    const detail = r.check(signals);
    const p = byRule[r.rule];
    const wasFiring = p?.firing === true;
    if (detail && !wasFiring) {
      out.fired.push({ ...r, detail, since: iso });
      out.updates.push({ rule: r.rule, firing: true, since: iso, last_notified: iso, detail });
    } else if (detail && wasFiring && now - Date.parse(p.last_notified || 0) >= REMIND_MS) {
      out.reminders.push({ ...r, detail, since: p.since });
      out.updates.push({ rule: r.rule, firing: true, since: p.since, last_notified: iso, detail });
    } else if (!detail && wasFiring) {
      out.resolved.push({ ...r, since: p.since, until: iso });
      out.updates.push({ rule: r.rule, firing: false, since: iso, last_notified: iso, detail: null });
    }
  }
  return out;
}

function ago(fromIso, toIso) {
  const m = Math.max(1, Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 60000));
  return m < 60 ? `${m} min` : m < 1440 ? `${(m / 60).toFixed(1)} h` : `${(m / 1440).toFixed(1)} days`;
}

/** One email per run covering every change. Returns null when there is nothing to send. */
function alertEmail({ fired, reminders, resolved }, now = Date.now()) {
  if (!fired.length && !reminders.length && !resolved.length) return null;
  const iso = new Date(now).toISOString();
  const problems = [...fired, ...reminders];
  const subject = problems.length
    ? `🔴 UNSWBC: ${problems.map((a) => a.title).join(', ')}${resolved.length ? ` (+${resolved.length} resolved)` : ''}`
    : `✅ UNSWBC resolved: ${resolved.map((a) => a.title).join(', ')}`;

  const block = (colour, heading, a, extra) =>
    `<div style="border-left:4px solid ${colour};padding:8px 12px;margin:0 0 12px;background:#f8f9fa">
<strong>${esc(heading)}: ${esc(a.title)}</strong><br><span style="font-size:14px">${esc(a.detail || extra)}</span>
${a.detail && extra ? `<br><span style="font-size:13px;color:#475569">${esc(extra)}</span>` : ''}</div>`;

  const html = layout(subject.replace(/^\S+ /, ''), [
    ...fired.map((a) => block('#dc2626', 'Firing', a, null)),
    ...reminders.map((a) => block('#dc2626', 'Still firing', a, `Started ${ago(a.since, iso)} ago.`)),
    ...resolved.map((a) => block('#16a34a', 'Resolved', a, `Lasted ${ago(a.since, a.until)}.`)),
  ].join(''));

  const text = [
    ...fired.map((a) => `FIRING: ${a.title} - ${a.detail}`),
    ...reminders.map((a) => `STILL FIRING (${ago(a.since, iso)}): ${a.title} - ${a.detail}`),
    ...resolved.map((a) => `RESOLVED after ${ago(a.since, a.until)}: ${a.title}`),
  ].join('\n');

  return { subject, html, text };
}

module.exports = { RULES, evaluate, alertEmail, REMIND_MS };
