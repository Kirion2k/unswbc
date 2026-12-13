// Private observability dashboard. Data comes from netlify/functions/stats.js (ADMIN_TOKEN-gated).
import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Container, Grid, Stack, Table, TableBody,
  TableCell, TableHead, TableRow, TextField, ToggleButton, ToggleButtonGroup, Typography, useMediaQuery,
} from '@mui/material';
import { LineChart } from '@mui/x-charts/LineChart';

const RANGES = [
  { hours: 24, label: '24h' },
  { hours: 168, label: '7d' },
  { hours: 672, label: '28d' },
];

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

const pct = (x, digits = 2) => (x == null ? '—' : `${(x * 100).toFixed(digits)}%`);
const fmtVital = (name, v) => (v == null ? '—' : name === 'CLS' ? v.toFixed(3) : `${Math.round(v)} ms`);
const fmtTime = (iso) => new Date(iso).toLocaleString();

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

function Panel({ title, children, action }) {
  return (
    <Card variant="outlined" sx={{ height: '100%' }}>
      <CardContent>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
          <Typography variant="h6" component="h2">{title}</Typography>
          {action}
        </Stack>
        {children}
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

function Breakdown({ title, rows }) {
  const max = Math.max(1, ...rows.map((r) => r.views));
  return (
    <Panel title={title}>
      {!rows.length ? <Empty /> : (
        <Stack spacing={1}>
          {rows.map((r) => (
            <Box key={r.key}>
              <Stack direction="row" justifyContent="space-between"><Typography variant="body2" noWrap title={r.key}>{r.key}</Typography><Typography variant="body2">{r.views}</Typography></Stack>
              <Box sx={{ height: 4, borderRadius: 2, bgcolor: 'action.hover' }}>
                <Box sx={{ height: 4, borderRadius: 2, bgcolor: 'primary.main', width: `${(r.views / max) * 100}%` }} />
              </Box>
            </Box>
          ))}
        </Stack>
      )}
    </Panel>
  );
}

function SloCard({ slo, target, good, total }) {
  const sli = total ? good / total : null;
  const budget = sli == null ? null : 1 - (1 - sli) / (1 - target);
  const met = sli != null && sli >= target;
  return (
    <Card variant="outlined" sx={{ height: '100%', borderColor: sli == null ? undefined : met ? 'success.main' : 'error.main' }}>
      <CardContent>
        <Typography variant="body2" color="text.secondary">{SLO_LABELS[slo] || slo}</Typography>
        <Typography variant="h5" sx={{ my: 0.5 }}>{pct(sli)}</Typography>
        <Typography variant="caption" color="text.secondary" component="div">target {pct(target, 1)} · {total} samples</Typography>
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
      <Typography variant="h4" component="h1" gutterBottom>Observability</Typography>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      <Box component="form" onSubmit={(e) => { e.preventDefault(); onSubmit(value.trim()); }}>
        <TextField fullWidth type="password" label="Admin token" autoComplete="current-password" value={value} onChange={(e) => setValue(e.target.value)} sx={{ mb: 2 }} />
        <Button fullWidth type="submit" variant="contained" disabled={!value.trim()}>View dashboard</Button>
      </Box>
    </Container>
  );
}

export default function AdminPage() {
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [token, setToken] = useState(readToken);
  const [hours, setHours] = useState(168);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/.netlify/functions/stats?hours=${hours}`, { headers: { authorization: `Bearer ${token}` } });
      if (res.status === 401) { writeToken(''); setToken(''); setError('Invalid token.'); return; }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setData(json);
    } catch (e) {
      setError(`Could not load stats: ${e.message}`);
    } finally {
      setLoading(false);
    }
  }, [token, hours]);

  useEffect(() => { load(); }, [load]);

  if (!token) return <Login error={error} onSubmit={(t) => { writeToken(t); setToken(t); }} />;

  const slo = data?.slo || [];
  const sloBy = Object.fromEntries(slo.map((s) => [s.slo, s]));
  const views = (data?.traffic || []).reduce((n, b) => n + b.views, 0);
  const sessions = sloBy.error_free_sessions?.total ?? 0;
  const errorCount = (data?.errors || []).reduce((n, e) => n + e.count, 0);

  // Vitals: one row per route, one column per metric.
  const vitalRows = {};
  (data?.vitals || []).forEach((v) => { (vitalRows[v.route] ||= {})[v.name] = v; });

  const latencyTargets = [...new Set((data?.latency || []).map((l) => l.target))];
  const latencyBuckets = [...new Set((data?.latency || []).map((l) => l.bucket))];
  const latencyBy = Object.fromEntries((data?.latency || []).map((l) => [`${l.bucket}|${l.target}`, l.avg_ms]));

  return (
    <Container maxWidth="xl" sx={{ pt: { xs: 12, md: 14 }, pb: 8 }}>
      <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ sm: 'center' }} spacing={2} sx={{ mb: 3 }}>
        <Box>
          <Typography variant="h4" component="h1">Observability</Typography>
          <Typography variant="body2" color="text.secondary">
            {data ? `Updated ${fmtTime(data.generatedAt)}` : 'Loading…'}
          </Typography>
        </Box>
        <Stack direction="row" spacing={1} alignItems="center">
          {loading && <CircularProgress size={20} aria-label="Loading" />}
          <ToggleButtonGroup size="small" exclusive value={hours} onChange={(_, v) => v && setHours(v)} aria-label="Time range">
            {RANGES.map((r) => <ToggleButton key={r.hours} value={r.hours}>{r.label}</ToggleButton>)}
          </ToggleButtonGroup>
          <Button size="small" onClick={load}>Refresh</Button>
          <Button size="small" color="inherit" onClick={() => { writeToken(''); setToken(''); setData(null); }}>Sign out</Button>
        </Stack>
      </Stack>

      {error && <Alert severity="error" sx={{ mb: 3 }}>{error}</Alert>}

      {data && (
        <Grid container spacing={2}>
          {[['Page views', views], ['Sessions', sessions], ['Errors', errorCount], ['Availability', pct(sloBy.availability?.total ? sloBy.availability.good / sloBy.availability.total : null, 2)]].map(([label, value]) => (
            <Grid item xs={6} md={3} key={label}>
              <Card variant="outlined"><CardContent>
                <Typography variant="body2" color="text.secondary">{label}</Typography>
                <Typography variant="h4">{value}</Typography>
              </CardContent></Card>
            </Grid>
          ))}

          <Grid item xs={12}><Typography variant="overline">Service level objectives</Typography></Grid>
          {slo.map((s) => <Grid item xs={12} sm={6} md={3} key={s.slo}><SloCard {...s} /></Grid>)}

          <Grid item xs={12}>
            <Panel title="Traffic">
              {!data.traffic.length ? <Empty /> : (
                <LineChart
                  height={280}
                  skipAnimation={reducedMotion}
                  xAxis={[{ scaleType: 'time', data: data.traffic.map((b) => new Date(b.bucket)) }]}
                  series={[
                    { label: 'Views', data: data.traffic.map((b) => b.views), showMark: false },
                    { label: 'Sessions', data: data.traffic.map((b) => b.sessions), showMark: false },
                  ]}
                />
              )}
            </Panel>
          </Grid>

          <Grid item xs={12} md={6} lg={4}><Breakdown title="Top pages" rows={data.pages} /></Grid>
          <Grid item xs={12} md={6} lg={4}><Breakdown title="Referrers" rows={data.referrers} /></Grid>
          <Grid item xs={12} md={6} lg={4}><Breakdown title="Countries" rows={data.countries} /></Grid>
          <Grid item xs={12} md={6}><Breakdown title="Devices" rows={data.devices} /></Grid>
          <Grid item xs={12} md={6}><Breakdown title="Browsers" rows={data.browsers} /></Grid>

          <Grid item xs={12}>
            <Panel title="Core Web Vitals (p75 by landing page)">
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
                  u.target, u.source, pct(u.ok_ratio), u.p95_ms == null ? '—' : `${Math.round(u.p95_ms)} ms`,
                  <Chip key="s" size="small" color={u.last_ok ? 'success' : 'error'} label={u.last_status ?? 'down'} />,
                ])}
              />
            </Panel>
          </Grid>

          <Grid item xs={12} lg={6}>
            <Panel title="Functions">
              <SimpleTable
                head={['Function', 'Calls', '5xx', 'Error rate', 'p95']}
                rows={data.functions.map((f) => [f.fn, f.calls, f.errors, pct(f.calls ? f.errors / f.calls : null), `${Math.round(f.p95_ms)} ms`])}
              />
            </Panel>
          </Grid>

          <Grid item xs={12}>
            <Panel title="Check latency (Netlify scheduler)">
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
      )}
    </Container>
  );
}
