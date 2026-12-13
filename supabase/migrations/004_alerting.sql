-- Alerting (email). Run once in the Supabase SQL editor after 003; safe to re-run.

-- One row per alert rule: remembers whether it is firing, so we email on change, not every 5 minutes.
create table if not exists alerts (
  rule          text primary key,
  firing        boolean not null default false,
  since         timestamptz not null default now(),
  last_notified timestamptz,
  detail        text
);
alter table alerts enable row level security;

-- Everything the alert rules need, in one round trip. Rules themselves live in
-- netlify/functions/_lib/alerts.js so they are unit-tested.
create or replace function obs_alert_signals()
returns jsonb
language sql stable as $$
  select jsonb_build_object(
    -- pages whose last 2 Netlify checks (within 30 min) both failed
    'site_down', (
      select coalesce(jsonb_agg(target order by target), '[]'::jsonb)
      from (
        select target
        from (select target, ok, row_number() over (partition by target order by ts desc) as rn
              from uptime_checks
              where source = 'netlify' and target in ('/', '/sessions') and ts > now() - interval '30 minutes') x
        where rn <= 2
        group by target
        having count(*) = 2 and bool_and(not ok)
      ) down
    ),
    'last_check_age_min', (
      select extract(epoch from now() - max(ts)) / 60 from uptime_checks where source = 'netlify'
    ),
    'token_ok', (
      select ok from uptime_checks where target = 'instagram-token' order by ts desc limit 1
    ),
    'errors_1h', (
      select count(*) from events where type in ('error', 'http_error') and ts > now() - interval '1 hour'
    ),
    'errors_hourly_baseline', (
      select count(*) / 167.0 from events
      where type in ('error', 'http_error') and ts > now() - interval '7 days' and ts <= now() - interval '1 hour'
    ),
    'top_error', (
      select name from events
      where type in ('error', 'http_error') and ts > now() - interval '1 hour'
      group by name order by count(*) desc limit 1
    ),
    'feed_5xx_15m', (
      select count(*) from function_invocations
      where fn = 'instagram-feed' and status >= 500 and ts > now() - interval '15 minutes'
    )
  )
$$;

revoke execute on function obs_alert_signals() from public, anon, authenticated;
