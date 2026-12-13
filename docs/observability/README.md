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
| Behaviour analytics (engagement, clicks, city, OS, flows, heatmap) | `supabase/migrations/002_behaviour_analytics.sql` |
| All-time totals (daily rollup kept forever, Sydney days) + visit log | `supabase/migrations/003_all_time.sql` |
| Browser SDK (page views, visible time, scroll depth, clicks, Web Vitals, errors) | `src/observability/telemetry.js`, `src/components/ErrorBoundary.js` |
| Ingest + validation (trust boundary) | `netlify/functions/ingest.js`, `netlify/functions/_lib/validate.js` |
| Function instrumentation | `netlify/functions/_lib/obs.js` |
| Synthetic checks | `netlify/functions/uptime-check.js`, `.github/workflows/uptime.yml` |
| Dashboard | `/admin` → `src/pages/AdminPage.js` → `netlify/functions/stats.js` |
| SLOs | `SLOs.md` |

Privacy: no cookies and no IP stored. Session id is random per tab (`sessionStorage`); `localStorage` keeps only a
"visited before" flag for new-vs-returning counts. City/region/country come from Netlify's IP geolocation (approximate;
campus Wi-Fi and mobile carriers usually resolve to Sydney). Referrers are reduced to hostnames. Clicks record the
link/button label and destination path only; `mailto:`/`tel:` links are stored as the scheme, never the address or number.

## What the dashboard shows
- **Visitor behaviour:** visitors (new vs returning), page views, pages per visit, average visit length (visible-tab time),
  bounce rate, visitors active in the last 30 minutes, a per-page table (time, scroll depth, entries, exit rate), most-clicked
  links and buttons, traffic sources and UTM campaigns, navigation paths, a visit-length histogram, a busiest-times heatmap
  (Sydney time), and cities, countries, device type, OS and browser.
- **All time** range: totals, a daily chart and top pages since tracking began (from `daily_rollup`, which is never deleted). Detailed panels still cover only the last 90 days of raw data.
- **Visit log:** one row per visit (most recent first, or sorted by longest / most pages / most clicks), filterable by new vs returning, device, country, a page visited, traffic source and errors. Expand a row for the full path, clicks, scroll depth and landing-page load time. Rows are visits, not people: there's no cross-day identifier by design.
- **Site health:** SLOs, Core Web Vitals, errors, uptime, function health and check latency.

Campaign tracking: add `?utm_source=instagram&utm_campaign=<name>` to links you post (e.g. in the Instagram bio or a story).
To exclude your own browser, open any page with `?notrack` once (`?track` undoes it, and also enables tracking on localhost for testing).

## Setup
1. Create a free Supabase project, then run `supabase/migrations/001_observability.sql`, then `002_behaviour_analytics.sql`, then `003_all_time.sql` in its SQL editor (001 enables `pg_cron`). All are safe to re-run.
2. In Netlify site env vars, set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (Project Settings → API keys → secret/service_role), and `ADMIN_TOKEN` (e.g. `openssl rand -hex 32`).
3. In GitHub repo settings, add secrets `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, and the variable `SITE_URL` (no trailing slash).
4. Deploy, then visit `/admin` and paste the token.

## Tests
`node --test netlify/functions/_lib/*.test.js`

## Email alerts and weekly report (phase 3)
Run `supabase/migrations/004_alerting.sql`, then set these Netlify env vars:

| Variable | Value |
|---|---|
| `RESEND_API_KEY` | API key from resend.com (free tier: 3,000 emails/month) |
| `ALERT_EMAIL_TO` | where emails go (comma-separate for several) |
| `ALERT_EMAIL_FROM` | optional; defaults to `UNSWBC Monitor <onboarding@resend.dev>` |

Without a verified domain, Resend only delivers to the email address that owns the Resend account, so sign up with the `ALERT_EMAIL_TO` address.

- **Alerts** (`alert-eval`, every 5 min): emails when a rule starts firing, a reminder once a day while it is still firing, and when it resolves. Rules (`netlify/functions/_lib/alerts.js`): site down (`/` or `/sessions` failed two checks in a row), uptime checks stopped (none for 20 min), Instagram token rejected, error spike (≥ 5 errors in an hour and over 3× the 7-day hourly average), Instagram feed failing (≥ 3 server errors in 15 min). State lives in the `alerts` table and is saved only after the email sends, so a failed send retries.
- **Weekly report** (`weekly-report`, Monday ~9am Sydney): last 7 days vs the week before, covering visitors, page views, visit length, uptime, errors, top pages, sources, clicks, cities and devices.
- **Test:** the **Send test email** button on `/admin` sends the weekly report immediately, marked [Test].
