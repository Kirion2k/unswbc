-- Observability schema for unswbc. Run once in the Supabase SQL editor.
-- All tables have RLS enabled with NO policies: only the service-role key (used by
-- Netlify functions) can read or write. Nothing is reachable with the public anon key.

create extension if not exists pg_cron;

-- ── Raw telemetry ────────────────────────────────────────────────────────────
create table if not exists events (
  id            bigint generated always as identity primary key,
  ts            timestamptz not null default now(),
  session_id    uuid not null,
  type          text not null check (type in ('page_view', 'web_vital', 'error', 'http_error')),
  route         text not null,
  name          text,             -- vital name | error message | http target
  value         double precision, -- vital value | http status
  rating        text,             -- good | needs-improvement | poor
  props         jsonb not null default '{}',
  country       text,
  device        text,
  browser       text,
  referrer_host text
);
create index if not exists events_type_ts  on events (type, ts desc);
create index if not exists events_route_ts on events (route, ts desc);

create table if not exists uptime_checks (
  id         bigint generated always as identity primary key,
  ts         timestamptz not null default now(),
  source     text not null check (source in ('netlify', 'github')),
  target     text not null,
  status     int,
  latency_ms int,
  ok         boolean not null,
  error      text
);
create index if not exists uptime_checks_ts on uptime_checks (ts desc);

create table if not exists function_invocations (
  id          bigint generated always as identity primary key,
  ts          timestamptz not null default now(),
  fn          text not null,
  status      int not null,
  duration_ms int not null,
  error       text
);
create index if not exists function_invocations_fn_ts on function_invocations (fn, ts desc);

-- Long-term traffic trend that survives raw-event retention.
create table if not exists daily_rollup (
  day      date not null,
  route    text not null,
  views    int  not null,
  sessions int  not null,
  primary key (day, route)
);

alter table events               enable row level security;
alter table uptime_checks        enable row level security;
alter table function_invocations enable row level security;
alter table daily_rollup         enable row level security;

-- ── Read-only query functions (the only thing /stats can call) ───────────────
create or replace function obs_traffic(p_hours int)
returns table (bucket timestamptz, views bigint, sessions bigint)
language sql stable as $$
  select date_trunc(case when p_hours <= 48 then 'hour' else 'day' end, ts),
         count(*), count(distinct session_id)
  from events
  where type = 'page_view' and ts > now() - make_interval(hours => p_hours)
  group by 1 order by 1
$$;

create or replace function obs_breakdown(p_hours int, p_dim text)
returns table (key text, views bigint)
language sql stable as $$
  select case p_dim
           when 'route'    then route
           when 'referrer' then coalesce(referrer_host, '(direct)')
           when 'country'  then coalesce(country, '(unknown)')
           when 'device'   then coalesce(device, '(unknown)')
           when 'browser'  then coalesce(browser, '(unknown)')
         end,
         count(*)
  from events
  where type = 'page_view' and ts > now() - make_interval(hours => p_hours)
  group by 1 order by 2 desc limit 10
$$;

create or replace function obs_vitals(p_hours int)
returns table (route text, name text, p75 double precision, samples bigint)
language sql stable as $$
  select route, name, percentile_cont(0.75) within group (order by value), count(*)
  from events
  where type = 'web_vital' and ts > now() - make_interval(hours => p_hours)
  group by 1, 2 order by 1, 2
$$;

create or replace function obs_errors(p_hours int)
returns table (type text, message text, count bigint, sessions bigint, last_seen timestamptz, route text)
language sql stable as $$
  select type, name, count(*), count(distinct session_id), max(ts),
         mode() within group (order by route)
  from events
  where type in ('error', 'http_error') and ts > now() - make_interval(hours => p_hours)
  group by 1, 2 order by 3 desc limit 20
$$;

create or replace function obs_uptime(p_hours int)
returns table (source text, target text, checks bigint, ok_ratio double precision,
               p95_ms double precision, last_status int, last_ok boolean, last_ts timestamptz)
language sql stable as $$
  select source, target, count(*), avg(ok::int)::float8,
         percentile_cont(0.95) within group (order by latency_ms),
         (array_agg(status order by ts desc))[1],
         (array_agg(ok     order by ts desc))[1],
         max(ts)
  from uptime_checks
  where ts > now() - make_interval(hours => p_hours)
  group by 1, 2 order by 1, 2
$$;

create or replace function obs_latency(p_hours int)
returns table (bucket timestamptz, target text, avg_ms double precision, failures bigint)
language sql stable as $$
  select date_trunc(case when p_hours <= 48 then 'hour' else 'day' end, ts), target,
         avg(latency_ms), count(*) filter (where not ok)
  from uptime_checks
  where source = 'netlify' and ts > now() - make_interval(hours => p_hours)
  group by 1, 2 order by 1, 2
$$;

create or replace function obs_functions(p_hours int)
returns table (fn text, calls bigint, errors bigint, p95_ms double precision)
language sql stable as $$
  select fn, count(*), count(*) filter (where status >= 500),
         percentile_cont(0.95) within group (order by duration_ms)
  from function_invocations
  where ts > now() - make_interval(hours => p_hours)
  group by 1 order by 2 desc
$$;

-- Every SLO is expressed as good/total so error budget = 1 - (1 - sli) / (1 - target).
-- Latency SLOs: "p75 <= threshold" is equivalent to ">= 75% of samples good".
-- See docs/observability/SLOs.md.
create or replace function obs_slo(p_hours int)
returns table (slo text, target double precision, good bigint, total bigint)
language sql stable as $$
  with w as (select now() - make_interval(hours => p_hours) as since)
  select 'availability', 0.995, count(*) filter (where ok), count(*)
    from uptime_checks, w where ts > since and target in ('/', '/sessions')
  union all
  select 'lcp_p75', 0.75, count(*) filter (where value <= 2500), count(*)
    from events, w where ts > since and type = 'web_vital' and name = 'LCP'
  union all
  select 'inp_p75', 0.75, count(*) filter (where value <= 200), count(*)
    from events, w where ts > since and type = 'web_vital' and name = 'INP'
  union all
  select 'cls_p75', 0.75, count(*) filter (where value <= 0.1), count(*)
    from events, w where ts > since and type = 'web_vital' and name = 'CLS'
  union all
  select 'error_free_sessions', 0.99,
         count(distinct session_id) filter (where type = 'page_view')
           - count(distinct session_id) filter (where type in ('error', 'http_error')),
         count(distinct session_id) filter (where type = 'page_view')
    from events, w where ts > since
  union all
  select 'feed_success', 0.99, count(*) filter (where status < 500), count(*)
    from function_invocations, w where ts > since and fn = 'instagram-feed'
  union all
  select 'feed_latency_p95', 0.95, count(*) filter (where duration_ms <= 1500), count(*)
    from function_invocations, w where ts > since and fn = 'instagram-feed'
$$;

-- Supabase grants EXECUTE on new public functions to anon/authenticated; take it back.
do $$
declare f text;
begin
  foreach f in array array['obs_traffic(int)', 'obs_breakdown(int,text)', 'obs_vitals(int)',
    'obs_errors(int)', 'obs_uptime(int)', 'obs_latency(int)', 'obs_functions(int)', 'obs_slo(int)']
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- ── Rollup + retention (UTC days) ────────────────────────────────────────────
select cron.schedule('obs-rollup', '15 0 * * *', $$
  insert into daily_rollup (day, route, views, sessions)
  select ts::date, route, count(*), count(distinct session_id)
  from events
  where type = 'page_view' and ts >= current_date - 1 and ts < current_date
  group by 1, 2
  on conflict (day, route) do update set views = excluded.views, sessions = excluded.sessions
$$);

select cron.schedule('obs-retention', '30 0 * * *', $$
  delete from events               where ts < now() - interval '90 days';
  delete from uptime_checks        where ts < now() - interval '90 days';
  delete from function_invocations where ts < now() - interval '90 days';
$$);
