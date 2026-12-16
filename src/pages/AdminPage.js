// Private analytics + observability dashboard. Data comes from netlify/functions/stats.js (ADMIN_TOKEN-gated).
import { IconSwap } from '../components/ui/icon-swap';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Container, Grid, IconButton, MenuItem, Stack, Tab, Table, TableBody,
  TableCell, TableHead, TableRow, Tabs, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography, useMediaQuery,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import { KeyboardArrowDown, KeyboardArrowUp } from '@mui/icons-material';
import { BarChart } from '@mui/x-charts/BarChart';
import { LineChart } from '@mui/x-charts/LineChart';

const RANGES = [
  { hours: 24, label: '24h' },
  { hours: 168, label: '7d' },
  { hours: 672, label: '28d' },
  { hours: 2160, label: 'All time' }, // detailed panels max out at raw retention (90 days)
];
const ALL_TIME = 2160;

// [good, poor] thresholds from web.dev; between them = needs improvement.
const VITAL_THRESHOLDS = { LCP: [2500, 4000], INP: [200, 500], CLS: [0.1, 0.25], FCP: [1800, 3000], TTFB: [800, 1800] };
const VITALS = Object.keys(VITAL_THRESHOLDS);

const SLO_LABELS = {
  availability: 'Availability (/ and /sessions)',
  lcp_p75: 'LCP p75 ≤ 2.5s',
  inp_p75: 'INP p75 ≤ 200ms',
  cls_p75: 'CLS p75 ≤ 0.1',
  error_free_sessions: 'Error-free sessions',
  feed_success: 'Instagram feed success',
  feed_latency_p95: 'Instagram feed p95 ≤ 1.5s',
};

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const pct = (x, digits = 1) => (x == null ? '—' : `${(x * 100).toFixed(digits)}%`);
const fmtVital = (name, v) => (v == null ? '—' : name === 'CLS' ? v.toFixed(3) : `${Math.round(v)} ms`);
const fmtTime = (iso) => new Date(iso).toLocaleString();
const fmtDay = (d) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
function fmtDuration(s) {
  if (s == null) return '—';
  const r = Math.round(s);
  return r < 60 ? `${r}s` : `${Math.floor(r / 60)}m ${String(r % 60).padStart(2, '0')}s`;
}

function vitalColor(name, v) {
  const [good, poor] = VITAL_THRESHOLDS[name];
  return v <= good ? 'success' : v <= poor ? 'warning' : 'error';
}

function readToken() {
  try { return sessionStorage.getItem('obs_admin_token') || ''; } catch { return ''; }
}
function writeToken(t) {
  try { t ? sessionStorage.setItem('obs_admin_token', t) : sessionStorage.removeItem('obs_admin_token'); } catch { /* storage disabled */ }
}

function Panel({ title, subtitle, children }) {
  return (
    <Card variant="outlined" sx={{ height: '100%' }}>
      <CardContent>
        <Typography variant="h6" component="h2">{title}</Typography>
        {subtitle && <Typography variant="body2" color="text.secondary">{subtitle}</Typography>}
        <Box sx={{ mt: 1.5 }}>{children}</Box>
      </CardContent>
    </Card>
  );
}

function Empty() {
  return <Typography color="text.secondary" variant="body2">No data in this range.</Typography>;
}

function SimpleTable({ head, rows }) {
  if (!rows.length) return <Empty />;
  return (
    <Box sx={{ overflowX: 'auto' }}>
      <Table size="small">
        <TableHead><TableRow>{head.map((h, i) => <TableCell key={h} align={i ? 'right' : 'left'}>{h}</TableCell>)}</TableRow></TableHead>
        <TableBody>
          {rows.map((cells, r) => (
            <TableRow key={r}>{cells.map((c, i) => <TableCell key={i} align={i ? 'right' : 'left'} sx={{ wordBreak: 'break-word' }}>{c}</TableCell>)}</TableRow>
          ))}
        </TableBody>
      </Table>
    </Box>
  );
}

function Bars({ rows }) {
  if (!rows.length) return <Empty />;
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <Stack spacing={1}>
      {rows.map((r) => (
        <Box key={r.key}>
          <Stack direction="row" justifyContent="space-between" spacing={1}>
            <Typography variant="body2" noWrap title={r.key}>{r.key}</Typography>
            <Typography variant="body2" sx={{ flexShrink: 0 }}>{r.value}{r.note && <Typography component="span" variant="caption" color="text.secondary"> · {r.note}</Typography>}</Typography>
          </Stack>
          <Box sx={{ height: 4, borderRadius: 2, bgcolor: 'action.hover' }}>
            <Box sx={{ height: 4, borderRadius: 2, bgcolor: 'primary.main', width: `${(r.value / max) * 100}%` }} />
          </Box>
        </Box>
      ))}
    </Stack>
  );
}

const breakdownRows = (rows) => rows.map((r) => ({ key: r.key, value: r.visitors, note: `${r.views} views` }));

function Stat({ label, value, hint }) {
  return (
    <Card variant="outlined" sx={{ height: '100%' }}><CardContent>
      <Typography variant="body2" color="text.secondary">{label}</Typography>
      <Typography variant="h4" component="p">{value}</Typography>
      {hint && <Typography variant="caption" color="text.secondary">{hint}</Typography>}
    </CardContent></Card>
  );
}

function Heatmap({ cells }) {
  const grid = {};
  cells.forEach((c) => { grid[`${c.dow}-${c.hour}`] = c.views; });
  const max = Math.max(1, ...cells.map((c) => c.views));
  if (!cells.length) return <Empty />;
  return (
    <Box sx={{ overflowX: 'auto' }}>
      <Box sx={{ display: 'grid', gridTemplateColumns: '36px repeat(24, minmax(18px, 1fr))', gap: '3px', minWidth: 520 }}>
        <span />
        {Array.from({ length: 24 }, (_, h) => (
          <Typography key={h} variant="caption" color="text.secondary" align="center">{h % 3 === 0 ? h : ''}</Typography>
        ))}
        {DAYS.map((d, i) => (
          <React.Fragment key={d}>
            <Typography variant="caption" color="text.secondary">{d}</Typography>
            {Array.from({ length: 24 }, (_, h) => {
              const v = grid[`${i + 1}-${h}`] || 0;
              return (
                <Tooltip key={h} title={`${d} ${String(h).padStart(2, '0')}:00 · ${v} views`}>
                  <Box sx={(t) => ({ aspectRatio: '1', borderRadius: 0.5, bgcolor: v ? alpha(t.palette.primary.main, 0.15 + 0.85 * (v / max)) : 'action.hover' })} />
                </Tooltip>
              );
            })}
          </React.Fragment>
        ))}
      </Box>
    </Box>
  );
}

function SloCard({ slo, target, good, total }) {
  const sli = total ? good / total : null;
  const budget = sli == null ? null : 1 - (1 - sli) / (1 - target);
  const met = sli != null && sli >= target;
  return (
    <Card variant="outlined" sx={{ height: '100%', borderColor: sli == null ? undefined : (theme) => alpha(theme.palette[met ? 'success' : 'error'].main, 0.6) }}>
      <CardContent>
        <Typography variant="body2" color="text.secondary">{SLO_LABELS[slo] || slo}</Typography>
        <Typography variant="h5" sx={{ my: 0.5 }}>{pct(sli, 2)}</Typography>
        <Typography variant="caption" color="text.secondary" component="div">target {pct(target)} · {total} samples</Typography>
        <Typography variant="caption" color={budget == null ? 'text.secondary' : budget > 0 ? 'success.main' : 'error.main'}>
          error budget left: {budget == null ? '—' : pct(Math.max(budget, -9.99), 0)}
        </Typography>
      </CardContent>
    </Card>
  );
}

function Login({ onSubmit, error }) {
  const [value, setValue] = useState('');
  return (
    <Container maxWidth="xs" sx={{ py: { xs: 14, md: 18 } }}>
      <Typography variant="h4" component="h1" gutterBottom>Analytics</Typography>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      <Box component="form" onSubmit={(e) => { e.preventDefault(); onSubmit(value.trim()); }}>
        <TextField fullWidth type="password" label="Admin token" autoComplete="current-password" value={value} onChange={(e) => setValue(e.target.value)} sx={{ mb: 2 }} />
        <Button fullWidth type="submit" variant="contained" disabled={!value.trim()}>View dashboard</Button>
      </Box>
    </Container>
  );
}

// Daily series with zero-filled gaps, so days without visits don't get drawn as a straight line.
function fillDays(rows) {
  if (!rows.length) return [];
  const by = Object.fromEntries(rows.map((r) => [r.day, r]));
  const out = [];
  const end = new Date(`${rows[rows.length - 1].day}T00:00:00`);
  for (let d = new Date(`${rows[0].day}T00:00:00`); d <= end; d.setDate(d.getDate() + 1)) {
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    out.push({ date: new Date(d), views: by[key]?.views ?? 0, visitors: by[key]?.visitors ?? 0 });
  }
  return out;
}

function AllTime({ data, reducedMotion }) {
  const a = data.alltime[0] || {};
  const daily = fillDays(data.alltimeDaily);
  return (
    <>
      <Grid item xs={12}>
        <Alert severity="info">
          Totals, the daily chart and all-time top pages go back to when tracking started. Everything else below covers the
          last 90 days, because detailed visit data is deleted after that.
        </Alert>
      </Grid>
      <Grid item xs={6} md={3}><Stat label="Tracking since" value={fmtDay(a.first_day)} hint={a.days ? `${a.days} days with visits` : null} /></Grid>
      <Grid item xs={6} md={3}><Stat label="All-time visitors" value={a.visitors ?? 0} hint="daily visitors added up" /></Grid>
      <Grid item xs={6} md={3}><Stat label="All-time page views" value={a.views ?? 0} /></Grid>
      <Grid item xs={6} md={3}><Stat label="Busiest day" value={a.best_day_visitors ?? '—'} hint={a.best_day ? `visitors on ${fmtDay(a.best_day)}` : null} /></Grid>
      <Grid item xs={12} md={8}>
        <Panel title="Visitors per day" subtitle="All time">
          {!daily.length ? <Empty /> : (
            <LineChart
              height={260}
              skipAnimation={reducedMotion}
              xAxis={[{ scaleType: 'time', data: daily.map((d) => d.date) }]}
              series={[
                { label: 'Page views', data: daily.map((d) => d.views), showMark: false, curve: 'linear' },
                { label: 'Visitors', data: daily.map((d) => d.visitors), showMark: false, curve: 'linear' },
              ]}
            />
          )}
        </Panel>
      </Grid>
      <Grid item xs={12} md={4}>
        <Panel title="Top pages" subtitle="All time, by page views">
          <Bars rows={data.alltimePages.map((p) => ({ key: p.route, value: p.views }))} />
        </Panel>
      </Grid>
      <Grid item xs={12}><Typography variant="overline">Last 90 days</Typography></Grid>
    </>
  );
}

function Behaviour({ data, reducedMotion }) {
  const o = data.overview[0] || {};
  const allTime = data.hours === ALL_TIME;
  return (
    <Grid container spacing={2}>
      {allTime && <AllTime data={data} reducedMotion={reducedMotion} />}
      <Grid item xs={6} md={4} lg={2}><Stat label="Visitors" value={o.visitors ?? 0} hint={o.visitors ? `${pct(o.returning_visitors / o.visitors, 0)} returning` : null} /></Grid>
      <Grid item xs={6} md={4} lg={2}><Stat label="Page views" value={o.views ?? 0} /></Grid>
      <Grid item xs={6} md={4} lg={2}><Stat label="Pages / visit" value={o.pages_per_visit?.toFixed(1) ?? '—'} /></Grid>
      <Grid item xs={6} md={4} lg={2}><Stat label="Avg visit length" value={fmtDuration(o.avg_visit_s)} hint="time with the tab visible" /></Grid>
      <Grid item xs={6} md={4} lg={2}><Stat label="Bounce rate" value={pct(o.bounce_rate, 0)} hint="left after one page" /></Grid>
      <Grid item xs={6} md={4} lg={2}><Stat label="Active now" value={o.active_now ?? 0} hint="last 30 minutes" /></Grid>

      {!allTime && <Grid item xs={12}>
        <Panel title="Visitors over time">
          {!data.traffic.length ? <Empty /> : (
            <LineChart
              height={260}
              skipAnimation={reducedMotion}
              xAxis={[{ scaleType: 'time', data: data.traffic.map((b) => new Date(b.bucket)) }]}
              series={[
                { label: 'Page views', data: data.traffic.map((b) => b.views), showMark: false },
                { label: 'Visitors', data: data.traffic.map((b) => b.sessions), showMark: false },
              ]}
            />
          )}
        </Panel>
      </Grid>}

      <Grid item xs={12}>
        <Panel title="Pages" subtitle="Entries = visits that started here · exit rate = share of views that ended the visit">
          <SimpleTable
            head={['Page', 'Views', 'Visitors', 'Avg time', 'Avg scroll', 'Entries', 'Exit rate']}
            rows={data.pages.map((p) => [
              p.route, p.views, p.visitors, fmtDuration(p.avg_time_s),
              p.avg_scroll == null ? '—' : `${Math.round(p.avg_scroll)}%`, p.entries, pct(p.exits / p.views, 0),
            ])}
          />
        </Panel>
      </Grid>

      <Grid item xs={12} md={6}>
        <Panel title="Most clicked" subtitle="Links and buttons; ↗ = leaves the site">
          <SimpleTable
            head={['Element', 'Goes to', 'Clicks', 'Visitors']}
            rows={data.clicks.map((c) => [c.label, `${c.external ? '↗ ' : ''}${c.href || '—'}`, c.clicks, c.visitors])}
          />
        </Panel>
      </Grid>
      <Grid item xs={12} md={6}>
        <Panel title="Where visitors come from" subtitle="UTM source, else referring site. Tag links like ?utm_source=instagram&utm_campaign=o-week">
          <Bars rows={data.sources.map((s) => ({ key: s.campaign ? `${s.source} · ${s.campaign}` : s.source, value: s.visitors }))} />
        </Panel>
      </Grid>

      <Grid item xs={12} md={6}>
        <Panel title="Navigation paths" subtitle="Most common page → next page">
          <SimpleTable head={['From', 'To', 'Times']} rows={data.flows.map((f) => [f.from_route, `→ ${f.to_route}`, f.count])} />
        </Panel>
      </Grid>
      <Grid item xs={12} md={6}>
        <Panel title="Visit length" subtitle="Visitors by total visible time">
          {!data.durations.some((d) => d.visitors) ? <Empty /> : (
            <BarChart
              height={240}
              skipAnimation={reducedMotion}
              xAxis={[{ scaleType: 'band', data: data.durations.map((d) => d.label) }]}
              series={[{ data: data.durations.map((d) => d.visitors), label: 'Visitors' }]}
              slotProps={{ legend: { hidden: true } }}
            />
          )}
        </Panel>
      </Grid>

      <Grid item xs={12}>
        <Panel title="Busiest times" subtitle="Page views by day and hour (Sydney time)">
          <Heatmap cells={data.heatmap} />
        </Panel>
      </Grid>

      <Grid item xs={12} md={6}>
        <Panel title="Cities" subtitle="Approximate, from the visitor's network (campus Wi-Fi and mobile data usually show as Sydney)">
          <Bars rows={breakdownRows(data.cities)} />
        </Panel>
      </Grid>
      <Grid item xs={12} md={6}><Panel title="Countries"><Bars rows={breakdownRows(data.countries)} /></Panel></Grid>
      <Grid item xs={12} md={4}><Panel title="Device type"><Bars rows={breakdownRows(data.devices)} /></Panel></Grid>
      <Grid item xs={12} md={4}><Panel title="Operating system"><Bars rows={breakdownRows(data.os)} /></Panel></Grid>
      <Grid item xs={12} md={4}><Panel title="Browser"><Bars rows={breakdownRows(data.browsers)} /></Panel></Grid>
    </Grid>
  );
}

function Health({ data, reducedMotion }) {
  const vitalRows = {};
  data.vitals.forEach((v) => { (vitalRows[v.route] ||= {})[v.name] = v; });
  const latencyTargets = [...new Set(data.latency.map((l) => l.target))];
  const latencyBuckets = [...new Set(data.latency.map((l) => l.bucket))];
  const latencyBy = Object.fromEntries(data.latency.map((l) => [`${l.bucket}|${l.target}`, l.avg_ms]));

  return (
    <Grid container spacing={2}>
      <Grid item xs={12}><Typography variant="overline">Service level objectives</Typography></Grid>
      {data.slo.map((s) => <Grid item xs={12} sm={6} md={3} key={s.slo}><SloCard {...s} /></Grid>)}

      <Grid item xs={12}>
        <Panel title="Core Web Vitals" subtitle="p75 by landing page">
          <SimpleTable
            head={['Route', ...VITALS, 'Samples (LCP)']}
            rows={Object.entries(vitalRows).map(([route, m]) => [
              route,
              ...VITALS.map((n) => (m[n] ? <Chip key={n} size="small" variant="outlined" color={vitalColor(n, m[n].p75)} label={fmtVital(n, m[n].p75)} /> : '—')),
              m.LCP?.samples ?? 0,
            ])}
          />
        </Panel>
      </Grid>

      <Grid item xs={12}>
        <Panel title="Errors">
          <SimpleTable
            head={['Message', 'Type', 'Route', 'Count', 'Sessions', 'Last seen']}
            rows={data.errors.map((e) => [e.message, e.type, e.route, e.count, e.sessions, fmtTime(e.last_seen)])}
          />
        </Panel>
      </Grid>

      <Grid item xs={12} lg={6}>
        <Panel title="Uptime checks">
          <SimpleTable
            head={['Target', 'Source', 'Up', 'p95', 'Last']}
            rows={data.uptime.map((u) => [
              u.target, u.source, pct(u.ok_ratio, 2), u.p95_ms == null ? '—' : `${Math.round(u.p95_ms)} ms`,
              <Chip key="s" size="small" color={u.last_ok ? 'success' : 'error'} label={u.last_status ?? 'down'} />,
            ])}
          />
        </Panel>
      </Grid>

      <Grid item xs={12} lg={6}>
        <Panel title="Functions">
          <SimpleTable
            head={['Function', 'Calls', '5xx', 'Error rate', 'p95']}
            rows={data.functions.map((f) => [f.fn, f.calls, f.errors, pct(f.calls ? f.errors / f.calls : null, 2), `${Math.round(f.p95_ms)} ms`])}
          />
        </Panel>
      </Grid>

      <Grid item xs={12}>
        <Panel title="Check latency" subtitle="Netlify scheduler">
          {!latencyBuckets.length ? <Empty /> : (
            <LineChart
              height={260}
              skipAnimation={reducedMotion}
              xAxis={[{ scaleType: 'time', data: latencyBuckets.map((b) => new Date(b)) }]}
              yAxis={[{ label: 'ms' }]}
              series={latencyTargets.map((t) => ({
                label: t, showMark: false, connectNulls: true,
                data: latencyBuckets.map((b) => latencyBy[`${b}|${t}`] ?? null),
              }))}
            />
          )}
        </Panel>
      </Grid>
    </Grid>
  );
}

const VISIT_FILTERS = { sort: 'recent', visitor: '', device: '', country: '', page: '', source: '', errors: '' };
const PAGE_SIZE = 50;

function relTime(iso) {
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
}

const place = (v) => [v.city, v.region, v.country].filter(Boolean).join(', ') || 'Unknown';

function FilterSelect({ label, value, onChange, options }) {
  return (
    <TextField
      select size="small" label={label} value={value} onChange={(e) => onChange(e.target.value)} sx={{ minWidth: 150 }}
      slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
    >
      {options.map(([v, text]) => <MenuItem key={v} value={v}>{text}</MenuItem>)}
    </TextField>
  );
}

function VisitRow({ v, open, onToggle }) {
  const path = v.pages || [];
  return (
    <>
      <TableRow hover onClick={onToggle} sx={{ cursor: 'pointer', '& > td': { borderBottom: open ? 'none' : undefined } }}>
        <TableCell padding="checkbox">
          <IconButton size="small" aria-label={open ? 'Hide visit details' : 'Show visit details'} aria-expanded={open}>
            <IconSwap active={open}><KeyboardArrowDown fontSize="small" /><KeyboardArrowUp fontSize="small" /></IconSwap>
          </IconButton>
        </TableCell>
        <TableCell sx={{ whiteSpace: 'nowrap' }}>
          <Tooltip title={fmtTime(v.started)}><span>{relTime(v.started)}</span></Tooltip>
        </TableCell>
        <TableCell>{place(v)}</TableCell>
        <TableCell>{[v.device, v.os, v.browser].filter(Boolean).join(' · ')}</TableCell>
        <TableCell>{v.campaign ? `${v.source} · ${v.campaign}` : v.source}</TableCell>
        <TableCell><Chip size="small" variant="outlined" color={v.is_returning ? 'primary' : 'default'} label={v.is_returning ? 'Returning' : 'New'} /></TableCell>
        <TableCell>
          {v.page_count}
          <Typography variant="caption" color="text.secondary" component="div" noWrap sx={{ maxWidth: 240 }}>
            {path.slice(0, 3).join(' → ')}{path.length > 3 ? ' → …' : ''}
          </Typography>
        </TableCell>
        <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtDuration(v.duration_s)}</TableCell>
        <TableCell align="right">{v.click_count}</TableCell>
        <TableCell align="right">{v.error_count ? <Chip size="small" color="error" label={v.error_count} /> : 0}</TableCell>
      </TableRow>
      {open && (
        <TableRow>
          <TableCell colSpan={10} sx={{ bgcolor: 'action.hover' }}>
            <Grid container spacing={2} sx={{ py: 1 }}>
              <Grid item xs={12} md={6}>
                <Typography variant="overline">Path through the site</Typography>
                <Stack direction="row" flexWrap="wrap" useFlexGap spacing={0.5} alignItems="center">
                  {path.map((p, i) => (
                    <React.Fragment key={i}>
                      {i > 0 && <Typography variant="body2" color="text.secondary">→</Typography>}
                      <Chip size="small" label={p} />
                    </React.Fragment>
                  ))}
                </Stack>
              </Grid>
              <Grid item xs={12} md={6}>
                <Typography variant="overline">Clicked</Typography>
                <Typography variant="body2">{v.clicks?.length ? v.clicks.join(', ') : 'Nothing'}</Typography>
              </Grid>
              {[
                ['Started', fmtTime(v.started)],
                ['Last activity', fmtTime(v.last_seen)],
                ['Deepest scroll', v.max_scroll == null ? '—' : `${Math.round(v.max_scroll)}%`],
                ['Landing page load (LCP)', v.lcp_ms == null ? '—' : `${(v.lcp_ms / 1000).toFixed(2)}s`],
                ['Visit id', v.session_id.slice(0, 8)],
              ].map(([k, val]) => (
                <Grid item xs={6} md={2.4} key={k}>
                  <Typography variant="caption" color="text.secondary" component="div">{k}</Typography>
                  <Typography variant="body2">{val}</Typography>
                </Grid>
              ))}
            </Grid>
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

function VisitLog({ token, hours, refreshKey, options, onUnauthorized }) {
  const [filters, setFilters] = useState(VISIT_FILTERS);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(null);
  const latest = useRef(0); // ignore responses from superseded filter changes

  const fetchPage = useCallback(async (offset) => {
    const id = ++latest.current;
    setLoading(true);
    setError(null);
    const qs = new URLSearchParams({ view: 'visits', hours, offset, limit: PAGE_SIZE });
    Object.entries(filters).forEach(([k, v]) => v && qs.set(k, v));
    try {
      const res = await fetch(`/.netlify/functions/stats?${qs}`, { headers: { authorization: `Bearer ${token}` } });
      if (res.status === 401) return onUnauthorized();
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      if (id !== latest.current) return;
      setTotal(json.total);
      setRows((prev) => (offset ? [...prev, ...json.rows] : json.rows));
    } catch (e) {
      if (id === latest.current) setError(`Could not load visits: ${e.message}`);
    } finally {
      if (id === latest.current) setLoading(false);
    }
  }, [token, hours, filters, onUnauthorized]);

  useEffect(() => { setOpen(null); fetchPage(0); }, [fetchPage, refreshKey]);

  const set = (k) => (v) => setFilters((f) => ({ ...f, [k]: v }));
  const any = [['', 'Any']];
  const unique = (xs) => [...new Set(xs.filter((x) => x && !x.startsWith('(unknown')))];

  return (
    <Stack spacing={2}>
      <Stack direction="row" flexWrap="wrap" useFlexGap spacing={1.5} alignItems="center">
        <FilterSelect label="Sort by" value={filters.sort} onChange={set('sort')}
          options={[['recent', 'Most recent'], ['longest', 'Longest visit'], ['pages', 'Most pages'], ['clicks', 'Most clicks']]} />
        <FilterSelect label="Visitor" value={filters.visitor} onChange={set('visitor')} options={[...any, ['new', 'New'], ['returning', 'Returning']]} />
        <FilterSelect label="Device" value={filters.device} onChange={set('device')} options={[...any, ['mobile', 'Mobile'], ['tablet', 'Tablet'], ['desktop', 'Desktop']]} />
        <FilterSelect label="Country" value={filters.country} onChange={set('country')} options={[...any, ...unique(options.countries.map((c) => c.key)).map((c) => [c, c])]} />
        <FilterSelect label="Visited page" value={filters.page} onChange={set('page')} options={[...any, ...unique(options.pages.map((p) => p.route)).map((p) => [p, p])]} />
        <FilterSelect label="Came from" value={filters.source} onChange={set('source')} options={[...any, ...unique(options.sources.map((s) => s.source)).map((s) => [s, s])]} />
        <FilterSelect label="Errors" value={filters.errors} onChange={set('errors')} options={[...any, ['yes', 'Had errors'], ['no', 'No errors']]} />
        <Button size="small" onClick={() => setFilters(VISIT_FILTERS)} disabled={JSON.stringify(filters) === JSON.stringify(VISIT_FILTERS)}>Reset</Button>
      </Stack>

      <Typography variant="body2" color="text.secondary">
        Each row is one visit (a browser tab's session). The site sets no cookies, so the same person on another day or device is a new row;
        "Returning" means this browser has visited before. Click a row for the full path. {total ? `${total} visits match.` : ''}
      </Typography>

      {error && <Alert severity="error">{error}</Alert>}

      <Card variant="outlined">
        <Box sx={{ overflowX: 'auto' }}>
          <Table size="small" sx={{ minWidth: 980 }}>
            <TableHead>
              <TableRow>
                <TableCell padding="checkbox" />
                {['When', 'Location', 'Device', 'Came from', 'Visitor', 'Pages', 'Time on site'].map((h) => <TableCell key={h}>{h}</TableCell>)}
                <TableCell align="right">Clicks</TableCell>
                <TableCell align="right">Errors</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((v) => (
                <VisitRow key={v.session_id} v={v} open={open === v.session_id} onToggle={() => setOpen(open === v.session_id ? null : v.session_id)} />
              ))}
              {!rows.length && !loading && (
                <TableRow><TableCell colSpan={10}><Empty /></TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </Box>
      </Card>

      <Stack direction="row" spacing={2} alignItems="center" justifyContent="center">
        {loading && <CircularProgress size={20} aria-label="Loading visits" />}
        {rows.length < total && !loading && (
          <Button variant="outlined" onClick={() => fetchPage(rows.length)}>Show more ({total - rows.length} left)</Button>
        )}
      </Stack>
    </Stack>
  );
}

export default function AdminPage() {
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [token, setToken] = useState(readToken);
  const [hours, setHours] = useState(168);
  const [tab, setTab] = useState('behaviour');
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [emailStatus, setEmailStatus] = useState(null); // { severity, text }

  const signOut = useCallback((message = null) => {
    writeToken('');
    setToken('');
    setData(null);
    setError(message);
  }, []);
  const onUnauthorized = useCallback(() => signOut('Invalid token.'), [signOut]);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/.netlify/functions/stats?hours=${hours}`, { headers: { authorization: `Bearer ${token}` } });
      if (res.status === 401) { onUnauthorized(); return; }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setData(json);
    } catch (e) {
      setError(`Could not load stats: ${e.message}`);
    } finally {
      setLoading(false);
    }
  }, [token, hours, onUnauthorized]);

  useEffect(() => { load(); }, [load]);

  const sendTestEmail = async () => {
    setEmailStatus({ severity: 'info', text: 'Sending test email…' });
    try {
      const res = await fetch('/.netlify/functions/stats?action=test-email', { method: 'POST', headers: { authorization: `Bearer ${token}` } });
      if (res.status === 401) { onUnauthorized(); return; }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setEmailStatus({ severity: 'success', text: `Test weekly report sent to ${json.to}. Check your inbox (and spam) in a minute.` });
    } catch (e) {
      setEmailStatus({ severity: 'error', text: `Test email failed: ${e.message}` });
    }
  };

  if (!token) return <Login error={error} onSubmit={(t) => { writeToken(t); setToken(t); }} />;

  return (
    <Container maxWidth="xl" sx={{ pt: { xs: 12, md: 14 }, pb: 8 }}>
      <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ sm: 'center' }} spacing={2} sx={{ mb: 2 }}>
        <Box>
          <Typography variant="h4" component="h1">Analytics</Typography>
          <Typography variant="body2" color="text.secondary">
            {data ? `Updated ${fmtTime(data.generatedAt)}` : 'Loading…'}
          </Typography>
        </Box>
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
          {loading && <CircularProgress size={20} aria-label="Loading" />}
          <ToggleButtonGroup size="small" exclusive value={hours} onChange={(_, v) => v && setHours(v)} aria-label="Time range">
            {RANGES.map((r) => <ToggleButton key={r.hours} value={r.hours}>{r.label}</ToggleButton>)}
          </ToggleButtonGroup>
          <Button size="small" onClick={() => { load(); setRefreshKey((k) => k + 1); }}>Refresh</Button>
          <Button size="small" onClick={sendTestEmail} disabled={emailStatus?.severity === 'info'}>Send test email</Button>
          <Button size="small" color="inherit" onClick={() => signOut()}>Sign out</Button>
        </Stack>
      </Stack>

      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 3, borderBottom: 1, borderColor: 'divider' }}>
        <Tab value="behaviour" label="Visitor behaviour" />
        <Tab value="visits" label="Visit log" />
        <Tab value="health" label="Site health" />
      </Tabs>

      {error && <Alert severity="error" sx={{ mb: 3 }}>{error}</Alert>}
      {emailStatus && <Alert severity={emailStatus.severity} onClose={() => setEmailStatus(null)} sx={{ mb: 3 }}>{emailStatus.text}</Alert>}
      {data?.failed?.length > 0 && (
        <Alert severity="warning" sx={{ mb: 3 }}>
          Some panels couldn't load ({data.failed.join(', ')}). Usually a Supabase migration hasn't been run; the stats function log has details.
        </Alert>
      )}

      {tab === 'visits' && (
        <VisitLog
          token={token}
          hours={hours}
          refreshKey={refreshKey}
          onUnauthorized={onUnauthorized}
          options={{ countries: data?.countries || [], pages: data?.pages || [], sources: data?.sources || [] }}
        />
      )}
      {data && tab === 'behaviour' && <Behaviour data={data} reducedMotion={reducedMotion} />}
      {data && tab === 'health' && <Health data={data} reducedMotion={reducedMotion} />}
    </Container>
  );
}
