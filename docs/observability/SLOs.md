# Service Level Objectives

Every SLO is a ratio of good events to total events, so the error budget is uniform:
`budget_remaining = 1 - (1 - SLI) / (1 - target)` (100% = untouched, ≤ 0% = blown).
They are computed by `obs_slo(p_hours)` in `supabase/migrations/001_observability.sql` and shown on `/admin`.
The default review window is 28 days.

| SLO | SLI (good / total) | Target | Source |
|---|---|---|---|
| Availability | successful checks of `/` and `/sessions` | 99.5% | `uptime_checks` (Netlify scheduler every 5 min + GitHub Actions every 10 min) |
| LCP | page loads with LCP ≤ 2.5s | 75% (= p75 ≤ 2.5s) | `events` web_vital |
| INP | page loads with INP ≤ 200ms | 75% (= p75 ≤ 200ms) | `events` web_vital |
| CLS | page loads with CLS ≤ 0.1 | 75% (= p75 ≤ 0.1) | `events` web_vital |
| Error-free sessions | sessions with no `error` / `http_error` event | 99% | `events` |
| Instagram feed success | `instagram-feed` invocations with status < 500 | 99% | `function_invocations` |
| Instagram feed latency | `instagram-feed` invocations ≤ 1.5s | 95% (= p95 ≤ 1.5s) | `function_invocations` |

99.5% availability over 28 days allows about 3.4 hours of downtime.

## Known blind spots
- Netlify-scheduled checks can't see a full Netlify outage; the GitHub watchdog covers that, but GitHub cron can be delayed under load.
- Visitors who block the beacon or opt out (`?notrack`) are invisible to traffic, vitals and error SLIs.
- Web Vitals are attributed to the landing page of a visit, not to later in-app (SPA) navigations.
