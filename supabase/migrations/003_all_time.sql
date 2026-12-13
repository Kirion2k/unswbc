-- All-time analytics + the per-visit log.
-- All-time: raw events are deleted after 90 days, so all-time numbers come from
-- daily_rollup (kept forever) plus raw events for the days not rolled up yet.
-- Days are Sydney calendar days. Run once in the Supabase SQL editor after 002; safe to re-run.

-- Roll up the last p_days complete days (Sydney time). Per-route rows plus a route = '(all)' row
-- per day with true distinct visitors for the whole site. Re-running a day overwrites it, so
-- missed cron runs (e.g. while the project was paused) heal on the next run.
create or replace function obs_rollup(p_days int)
returns void
language sql as $$
  with e as (
    select (ts at time zone 'Australia/Sydney')::date as d, route, session_id
    from events
    where type = 'page_view' and ts >= now() - make_interval(days => p_days + 2)
  ),
  today as (select (now() at time zone 'Australia/Sydney')::date as d)
  insert into daily_rollup (day, route, views, sessions)
  select e.d, coalesce(e.route, '(all)'), count(*), count(distinct e.session_id)
  from e, today
  where e.d >= today.d - p_days and e.d < today.d -- whole days only, never today
  group by grouping sets ((e.d, e.route), (e.d))
  on conflict (day, route) do update set views = excluded.views, sessions = excluded.sessions
$$;

-- Earlier versions rolled up UTC days without '(all)' rows: rebuild from the raw data still
-- available (retention keeps 90 days, so the last 89 whole days are complete).
delete from daily_rollup where day >= (now() at time zone 'Australia/Sydney')::date - 89;
select obs_rollup(89);

-- Replace the 001 job: run just after Sydney midnight (13:15/14:15 UTC depending on DST),
-- re-rolling the last 30 days to cover any gaps.
select cron.unschedule('obs-rollup') where exists (select 1 from cron.job where jobname = 'obs-rollup');
select cron.schedule('obs-rollup', '15 14 * * *', 'select obs_rollup(30)');

create or replace function obs_alltime_daily()
returns table (day date, views bigint, visitors bigint)
language sql stable as $$
  with cutoff as (select coalesce(max(day), '-infinity'::date) as d from daily_rollup)
  select r.day, r.views::bigint, r.sessions::bigint
  from daily_rollup r
  where r.route = '(all)'
  union all
  select (ts at time zone 'Australia/Sydney')::date, count(*), count(distinct session_id)
  from events, cutoff
  where type = 'page_view' and (ts at time zone 'Australia/Sydney')::date > cutoff.d
  group by 1
  order by 1
$$;

-- Visitors = sum of daily visitors (someone visiting on 3 days counts 3 times).
create or replace function obs_alltime()
returns table (first_day date, days bigint, views bigint, visitors bigint, best_day date, best_day_visitors bigint)
language sql stable as $$
  with d as (select * from obs_alltime_daily())
  select (select min(day) from d), (select count(*) from d),
         (select coalesce(sum(views), 0)::bigint from d), (select coalesce(sum(visitors), 0)::bigint from d),
         best.day, best.visitors
  from (select 1) one
  left join lateral (select day, visitors from d order by visitors desc, day desc limit 1) best on true
$$;

create or replace function obs_alltime_pages()
returns table (route text, views bigint)
language sql stable as $$
  with cutoff as (select coalesce(max(day), '-infinity'::date) as d from daily_rollup)
  select route, sum(views)::bigint
  from (
    select r.route, r.views from daily_rollup r where r.route <> '(all)'
    union all
    select e.route, 1 from events e, cutoff
    where e.type = 'page_view' and (e.ts at time zone 'Australia/Sydney')::date > cutoff.d
  ) t
  group by 1 order by 2 desc limit 10
$$;

-- Visit log: one row per visit (session = one browser tab), filterable and sortable.
-- Filters are plain parameters (no dynamic SQL); null means "don't filter".
create or replace function obs_visits(
  p_hours int, p_sort text default 'recent', p_device text default null, p_country text default null,
  p_visitor text default null, p_page text default null, p_source text default null, p_errors boolean default null,
  p_limit int default 50, p_offset int default 0)
returns table (session_id uuid, started timestamptz, last_seen timestamptz, duration_s double precision,
               page_count bigint, pages text[], click_count bigint, clicks text[], error_count bigint,
               is_returning boolean, source text, campaign text, city text, region text, country text,
               device text, os text, browser text, lcp_ms double precision, max_scroll double precision, total bigint)
language sql stable as $$
  with s as (
    select e.session_id,
           min(ts), max(ts),
           coalesce(sum(value) filter (where type = 'engagement'), 0) / 1000.0,
           count(*) filter (where type = 'page_view'),
           array_agg(route order by ts) filter (where type = 'page_view'),
           count(*) filter (where type = 'click'),
           array_agg(name order by ts) filter (where type = 'click'),
           count(*) filter (where type in ('error', 'http_error')),
           coalesce(bool_or((props->>'ret')::boolean) filter (where type = 'page_view'), false),
           (array_agg(coalesce(props->>'utm_source', referrer_host, '(direct)') order by ts) filter (where type = 'page_view'))[1],
           (array_agg(props->>'utm_campaign' order by ts) filter (where type = 'page_view'))[1],
           (array_agg(city    order by ts) filter (where type = 'page_view'))[1],
           (array_agg(region  order by ts) filter (where type = 'page_view'))[1],
           (array_agg(country order by ts) filter (where type = 'page_view'))[1],
           (array_agg(device  order by ts) filter (where type = 'page_view'))[1],
           (array_agg(os      order by ts) filter (where type = 'page_view'))[1],
           (array_agg(browser order by ts) filter (where type = 'page_view'))[1],
           (array_agg(value order by ts) filter (where type = 'web_vital' and name = 'LCP'))[1],
           max((props->>'scroll')::float8) filter (where type = 'engagement')
    from events e
    where ts > now() - make_interval(hours => p_hours)
    group by e.session_id
    having count(*) filter (where type = 'page_view') > 0
  ),
  f as (
    select * from s as v(session_id, started, last_seen, duration_s, page_count, pages, click_count, clicks, error_count,
                         is_returning, source, campaign, city, region, country, device, os, browser, lcp_ms, max_scroll)
    where (p_device  is null or v.device = p_device)
      and (p_country is null or v.country = p_country)
      and (p_visitor is null or v.is_returning = (p_visitor = 'returning'))
      and (p_page    is null or p_page = any(v.pages))
      and (p_source  is null or v.source = p_source)
      and (p_errors  is null or (v.error_count > 0) = p_errors)
  )
  select f.*, count(*) over ()
  from f
  order by case when p_sort = 'longest' then f.duration_s  end desc nulls last,
           case when p_sort = 'pages'   then f.page_count  end desc nulls last,
           case when p_sort = 'clicks'  then f.click_count end desc nulls last,
           f.started desc
  limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0)
$$;

do $$
declare f text;
begin
  foreach f in array array['obs_rollup(int)', 'obs_alltime_daily()', 'obs_alltime()', 'obs_alltime_pages()',
    'obs_visits(int,text,text,text,text,text,text,boolean,int,int)']
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;
