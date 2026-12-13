-- Behaviour analytics: engagement time, scroll depth, clicks, city-level geo, OS,
-- new vs returning visitors, entry/exit pages, navigation flows, busiest hours.
-- Run once in the Supabase SQL editor after 001_observability.sql.

alter table events add column if not exists city   text;
alter table events add column if not exists region text;
alter table events add column if not exists os     text;

alter table events drop constraint if exists events_type_check;
alter table events add constraint events_type_check
  check (type in ('page_view', 'web_vital', 'error', 'http_error', 'engagement', 'click'));

create index if not exists events_session_ts on events (session_id, ts);

-- Visitors = distinct sessions (a session is one browser tab visit).
drop function if exists obs_breakdown(int, text);
create function obs_breakdown(p_hours int, p_dim text)
returns table (key text, visitors bigint, views bigint)
language sql stable as $$
  select case p_dim
           when 'route'   then route
           when 'country' then coalesce(country, '(unknown)')
           when 'city'    then coalesce(nullif(concat_ws(', ', city, region, country), ''), '(unknown)')
           when 'device'  then coalesce(device, '(unknown)')
           when 'browser' then coalesce(browser, '(unknown)')
           when 'os'      then coalesce(os, '(unknown)')
         end,
         count(distinct session_id), count(*)
  from events
  where type = 'page_view' and ts > now() - make_interval(hours => p_hours)
  group by 1 order by 2 desc, 3 desc limit 15
$$;

-- Headline numbers.
create or replace function obs_overview(p_hours int)
returns table (visitors bigint, returning_visitors bigint, views bigint, bounce_rate double precision,
               pages_per_visit double precision, avg_visit_s double precision, active_now bigint)
language sql stable as $$
  with s as (
    select session_id,
           count(*) filter (where type = 'page_view')                            as pv,
           bool_or(type = 'page_view' and (props->>'ret')::boolean)               as ret,
           coalesce(sum(value) filter (where type = 'engagement'), 0)             as ms
    from events
    where ts > now() - make_interval(hours => p_hours)
    group by 1
    having count(*) filter (where type = 'page_view') > 0
  )
  select count(*), count(*) filter (where ret), coalesce(sum(pv), 0),
         avg((pv = 1)::int)::float8, avg(pv)::float8, avg(ms) / 1000.0,
         (select count(distinct session_id) from events where ts > now() - interval '30 minutes')
  from s
$$;

-- Per-page behaviour: views, visitors, avg visible time, avg max scroll, entries, exits.
create or replace function obs_pages(p_hours int)
returns table (route text, views bigint, visitors bigint, avg_time_s double precision,
               avg_scroll double precision, entries bigint, exits bigint)
language sql stable as $$
  with pv as (
    select session_id, route,
           row_number() over (partition by session_id order by ts)      as n_first,
           row_number() over (partition by session_id order by ts desc) as n_last
    from events
    where type = 'page_view' and ts > now() - make_interval(hours => p_hours)
  ),
  eng as (
    select route, sum(value) as ms
    from events
    where type = 'engagement' and ts > now() - make_interval(hours => p_hours)
    group by 1
  ),
  scroll as (
    select route, avg(mx) as pct
    from (select session_id, route, max((props->>'scroll')::float8) as mx
          from events
          where type = 'engagement' and ts > now() - make_interval(hours => p_hours)
          group by 1, 2) per_visit
    group by 1
  )
  select pv.route, count(*), count(distinct pv.session_id),
         coalesce(max(eng.ms), 0) / count(*) / 1000.0,
         max(scroll.pct),
         count(*) filter (where n_first = 1), count(*) filter (where n_last = 1)
  from pv
  left join eng    on eng.route = pv.route
  left join scroll on scroll.route = pv.route
  group by pv.route order by 2 desc limit 25
$$;

-- Where visits come from: UTM source wins, then the external referrer, else direct.
create or replace function obs_sources(p_hours int)
returns table (source text, campaign text, visitors bigint)
language sql stable as $$
  select coalesce(props->>'utm_source', referrer_host, '(direct)'), props->>'utm_campaign', count(*)
  from (select distinct on (session_id) *
        from events
        where type = 'page_view' and ts > now() - make_interval(hours => p_hours)
        order by session_id, ts) first_view
  group by 1, 2 order by 3 desc limit 15
$$;

create or replace function obs_clicks(p_hours int)
returns table (label text, href text, external boolean, clicks bigint, visitors bigint, route text)
language sql stable as $$
  select name, props->>'href', bool_or((props->>'ext')::boolean), count(*), count(distinct session_id),
         mode() within group (order by route)
  from events
  where type = 'click' and ts > now() - make_interval(hours => p_hours)
  group by 1, 2 order by 4 desc limit 25
$$;

-- Most common page → next page transitions.
create or replace function obs_flows(p_hours int)
returns table (from_route text, to_route text, count bigint)
language sql stable as $$
  select route, next_route, count(*)
  from (select route, lead(route) over (partition by session_id order by ts) as next_route
        from events
        where type = 'page_view' and ts > now() - make_interval(hours => p_hours)) t
  where next_route is not null and next_route <> route
  group by 1, 2 order by 3 desc limit 15
$$;

-- Visit length distribution (visible time per session).
create or replace function obs_durations(p_hours int)
returns table (bucket int, label text, visitors bigint)
language sql stable as $$
  with s as (
    select session_id, coalesce(sum(value) filter (where type = 'engagement'), 0) / 1000.0 as secs
    from events
    where ts > now() - make_interval(hours => p_hours)
    group by 1
    having count(*) filter (where type = 'page_view') > 0
  ),
  b(bucket, label, lo, hi) as (values
    (1, '< 10s', 0, 10), (2, '10–30s', 10, 30), (3, '30s–1m', 30, 60),
    (4, '1–3m', 60, 180), (5, '3–10m', 180, 600), (6, '10m+', 600, 1e9))
  select b.bucket, b.label, count(s.session_id)
  from b left join s on s.secs >= b.lo and s.secs < b.hi
  group by 1, 2 order by 1
$$;

-- Page views by weekday (1 = Mon) × hour, in Sydney time.
create or replace function obs_heatmap(p_hours int)
returns table (dow int, hour int, views bigint)
language sql stable as $$
  select extract(isodow from ts at time zone 'Australia/Sydney')::int,
         extract(hour   from ts at time zone 'Australia/Sydney')::int,
         count(*)
  from events
  where type = 'page_view' and ts > now() - make_interval(hours => p_hours)
  group by 1, 2
$$;

do $$
declare f text;
begin
  foreach f in array array['obs_breakdown(int,text)', 'obs_overview(int)', 'obs_pages(int)', 'obs_sources(int)',
    'obs_clicks(int)', 'obs_flows(int)', 'obs_durations(int)', 'obs_heatmap(int)']
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;
