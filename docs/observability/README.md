# Observability

A self-hosted pipeline (no paid Netlify analytics):

```
Browser ──sendBeacon──▶ ingest fn ─▶ Supabase (Postgres) ◀─ uptime-check fn (*/5) / GitHub Actions (*/10)
                                         ▲            ◀─ withObs() around every Instagram fn
/admin (ADMIN_TOKEN) ──▶ stats fn ──RPC──┘
```

| Piece | Where |
|---|---|
| Schema, query functions, rollup + 90-day retention | `supabase/migrations/001_observability.sql` |
| Browser SDK (page views, Web Vitals, errors) | `src/observability/telemetry.js`, `src/components/ErrorBoundary.js` |
| Ingest + validation (trust boundary) | `netlify/functions/ingest.js`, `netlify/functions/_lib/validate.js` |
| Function instrumentation | `netlify/functions/_lib/obs.js` |
| Synthetic checks | `netlify/functions/uptime-check.js`, `.github/workflows/uptime.yml` |
| Dashboard | `/admin` → `src/pages/AdminPage.js` → `netlify/functions/stats.js` |
| SLOs | `SLOs.md` |

Privacy: no cookies and no IP stored. Session id is random per tab (`sessionStorage`), country comes from Netlify's geo header, and referrers are reduced to hostnames.
To exclude your own browser, open any page with `?notrack` once (`?track` undoes it, and also enables tracking on localhost for testing).

## Setup
1. Create a free Supabase project, then run `supabase/migrations/001_observability.sql` in its SQL editor (it enables `pg_cron`).
2. In Netlify site env vars, set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (Project Settings → API keys → secret/service_role), and `ADMIN_TOKEN` (e.g. `openssl rand -hex 32`).
3. In GitHub repo settings, add secrets `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, and the variable `SITE_URL` (no trailing slash).
4. Deploy, then visit `/admin` and paste the token.

## Tests
`node --test netlify/functions/_lib/*.test.js`

## Next: alerting (phase 3)
A scheduled `alert-eval` function that evaluates rules (2 consecutive failed checks, error spike vs 7-day baseline, Instagram token failing, SLO fast burn), keeps fire/resolve state in an `alerts` table, and notifies a Discord webhook and email.
