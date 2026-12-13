// Weekly analytics email: last 7 days, compared with the 7 days before.
const { rpc } = require('./supabase');
const { layout, table, esc } = require('./email');

const sydneyToday = (now) => new Date(now).toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' }); // YYYY-MM-DD
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

function sumDays(daily, from, to) {
  return daily
    .filter((d) => d.day >= from && d.day <= to)
    .reduce((t, d) => ({ views: t.views + Number(d.views), visitors: t.visitors + Number(d.visitors) }), { views: 0, visitors: 0 });
}

// null when there is no previous week to compare with (e.g. the first report).
function change(now, before) {
  if (!before) return null;
  const pct = Math.round(((now - before) / before) * 100);
  return `${pct >= 0 ? '▲' : '▼'} ${Math.abs(pct)}%`;
}
const vsPrev = (now, before) => (change(now, before) ? `${change(now, before)} vs previous week` : 'no previous week to compare');

function fmtDuration(s) {
  const r = Math.round(Number(s) || 0);
  return r < 60 ? `${r}s` : `${Math.floor(r / 60)}m ${String(r % 60).padStart(2, '0')}s`;
}

const pct = (x, d = 0) => (x == null || Number.isNaN(x) ? '–' : `${(x * 100).toFixed(d)}%`);

/** Pure: turn query results into the email. Exported for tests. */
function renderReport(d, { now = Date.now(), test = false } = {}) {
  const today = sydneyToday(now);
  const thisWeek = sumDays(d.daily, addDays(today, -7), addDays(today, -1));
  const lastWeek = sumDays(d.daily, addDays(today, -14), addDays(today, -8));
  const o = d.overview[0] || {};
  const slo = Object.fromEntries(d.slo.map((s) => [s.slo, s]));
  const ratio = (s) => (s && s.total ? s.good / s.total : null);
  const errors = d.errors.reduce((n, e) => n + Number(e.count), 0);
  const range = `${addDays(today, -7)} to ${addDays(today, -1)}`;

  const stat = (label, value, sub) =>
    `<td style="padding:8px;width:33%;vertical-align:top"><div style="font-size:12px;color:#475569">${esc(label)}</div>
<div style="font-size:22px;font-weight:700">${esc(value)}</div><div style="font-size:12px;color:#475569">${esc(sub || '')}</div></td>`;
  const h2 = (t) => `<h2 style="font-size:16px;margin:20px 0 8px;color:#1c3c6f">${esc(t)}</h2>`;

  const delta = change(thisWeek.visitors, lastWeek.visitors);
  const subject = `${test ? '[Test] ' : ''}UNSWBC weekly report: ${thisWeek.visitors} visitors${delta ? ` (${delta})` : ''}`;
  const html = layout(`Weekly report · ${range}`, `
${test ? '<p style="background:#fef3c7;padding:8px 12px;border-radius:8px;font-size:14px">This is a test email sent from the dashboard. The real one arrives every Monday morning.</p>' : ''}
<table style="width:100%;border-collapse:collapse"><tr>
${stat('Visitors', thisWeek.visitors, vsPrev(thisWeek.visitors, lastWeek.visitors))}
${stat('Page views', thisWeek.views, vsPrev(thisWeek.views, lastWeek.views))}
${stat('Avg visit', fmtDuration(o.avg_visit_s), `${pct(o.bounce_rate)} left after one page`)}
</tr><tr>
${stat('Returning', o.visitors ? pct(o.returning_visitors / o.visitors) : '–', 'of visitors')}
${stat('Uptime', pct(ratio(slo.availability), 2), 'target 99.5%')}
${stat('Errors', errors, ratio(slo.error_free_sessions) == null ? '' : `${pct(ratio(slo.error_free_sessions), 1)} of visits error-free`)}
</tr></table>
${h2('Top pages')}${table(['Page', 'Views', 'Avg time'], d.pages.slice(0, 5).map((p) => [p.route, p.views, fmtDuration(p.avg_time_s)]))}
${h2('Where visitors came from')}${table(['Source', 'Visitors'], d.sources.slice(0, 5).map((s) => [s.campaign ? `${s.source} · ${s.campaign}` : s.source, s.visitors]))}
${h2('Most clicked')}${table(['Element', 'Goes to', 'Clicks'], d.clicks.slice(0, 5).map((c) => [c.label, c.href || '–', c.clicks]))}
${h2('Cities')}${table(['City', 'Visitors'], d.cities.slice(0, 5).map((c) => [c.key, c.visitors]))}
${h2('Devices')}${table(['Device', 'Visitors'], d.devices.map((c) => [c.key, c.visitors]))}
${d.errors.length ? h2('Top errors') + table(['Error', 'Page', 'Count'], d.errors.slice(0, 3).map((e) => [e.message, e.route, e.count])) : ''}`);

  const text = [
    `UNSWBC weekly report (${range})`,
    `Visitors: ${thisWeek.visitors}${delta ? ` (${delta})` : ''}, page views: ${thisWeek.views}`,
    `Uptime: ${pct(ratio(slo.availability), 2)}, errors: ${errors}`,
    `Top pages: ${d.pages.slice(0, 5).map((p) => `${p.route} (${p.views})`).join(', ')}`,
  ].join('\n');

  return { subject, html, text };
}

async function buildWeeklyReport(opts) {
  const p = { p_hours: 168 };
  const [overview, daily, pages, sources, clicks, cities, devices, slo, errors] = await Promise.all([
    rpc('obs_overview', p),
    rpc('obs_alltime_daily', {}),
    rpc('obs_pages', p),
    rpc('obs_sources', p),
    rpc('obs_clicks', p),
    rpc('obs_breakdown', { ...p, p_dim: 'city' }),
    rpc('obs_breakdown', { ...p, p_dim: 'device' }),
    rpc('obs_slo', p),
    rpc('obs_errors', p),
  ]);
  return renderReport({ overview, daily, pages, sources, clicks, cities, devices, slo, errors }, opts);
}

module.exports = { buildWeeklyReport, renderReport, sydneyToday, addDays };
