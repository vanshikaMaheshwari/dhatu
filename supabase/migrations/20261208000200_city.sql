-- Milestone 5: smart city.
--   * city_dashboard(): aggregated, anonymised data for City Officers (and auditors)
--   * submit_citizen_report(): public (no login), rate-limited burning/dumping reports
--   * mark_report_action(): an officer marks a report "action taken"
-- Officers never get raw lot rows (exact GPS, seller); only aggregates.
--   New error codes: DH009 outside_area (see 20261207000300_functions.sql for the rest).

insert into public.app_settings (key, value, description) values
  ('city_cell_deg', '0.01'::jsonb, 'Map grid cell size in degrees (about 1.1 km) used to anonymise lot locations on the city map'),
  ('city_min_sellers_per_cell', '2'::jsonb, 'A map cell is shown only if lots in it come from at least this many different sellers (privacy)'),
  ('report_area', '{"lat_min":28.40,"lat_max":28.89,"lng_min":76.83,"lng_max":77.35}'::jsonb, 'Citizen reports are accepted only inside this box (approximate Delhi NCT)')
on conflict (key) do nothing;

-- ---------------------------------------------------------------- city dashboard
-- p_days: only lots/reports from the last p_days days; null = all time.
-- Outcomes: repaired_reused = refurbished, in repair, or sold to a refurbisher/repairer;
--           recycled = sold to a registered recycler; unresolved = still listed (or cancelled).
create or replace function public.city_dashboard(p_days int default null)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v_since    timestamptz;
  v_cell     numeric := public.setting_num('city_cell_deg', 0.01);
  v_min_sell int := public.setting_num('city_min_sellers_per_cell', 2)::int;
  v_result   jsonb;
begin
  if public.my_role() is distinct from 'officer' and public.my_role() is distinct from 'auditor' then
    raise exception using errcode = 'DH004', message = 'not_allowed';
  end if;
  if p_days is not null and (p_days < 1 or p_days > 3650) then
    raise exception using errcode = 'DH005', message = 'invalid_input';
  end if;
  v_since := case when p_days is null then '-infinity'::timestamptz else now() - make_interval(days => p_days) end;

  with l as (
    select l.*,
           case
             when l.status in ('refurbished', 'in_repair') then 'repaired_reused'
             when l.status = 'sold' and b.kind in ('refurbisher', 'repairer') then 'repaired_reused'
             when l.status = 'sold' then 'recycled'
             else 'unresolved'
           end as outcome,
           l.status in ('sold', 'refurbished') as done
    from public.lots l
    left join public.businesses b on b.profile_id = l.buyer_id
    where l.created_at >= v_since
  ),
  totals as (
    select jsonb_build_object(
      'lots', count(*),
      'weight_kg', coalesce(round(sum(weight_kg), 1), 0),
      'lots_formal', count(*) filter (where done),
      'kg_formal', coalesce(round(sum(weight_kg) filter (where done), 1), 0),
      'paid_to_workers_inr', coalesce(sum(final_price_inr) filter (where done), 0),
      'materials_kg', coalesce(round(sum((impact ->> 'materials_kg')::numeric) filter (where done), 1), 0),
      'co2e_kg', coalesce(round(sum((impact ->> 'co2e_kg')::numeric) filter (where done), 1), 0),
      'cable_unburnt_kg', coalesce(round(sum((impact ->> 'cable_unburnt_kg')::numeric) filter (where done), 1), 0),
      'battery_kg', coalesce(round(sum((impact ->> 'battery_kg')::numeric) filter (where done), 1), 0),
      'devices_repaired_reused', coalesce(sum(quantity) filter (where outcome = 'repaired_reused' and status <> 'in_repair'), 0),
      'workers', count(distinct seller_id)) as j
    from l
  ),
  outcomes as (
    select jsonb_object_agg(o.outcome, jsonb_build_object('lots', coalesce(x.lots, 0), 'kg', coalesce(x.kg, 0))) as j
    from (values ('repaired_reused'), ('recycled'), ('unresolved')) o(outcome)
    left join (select outcome, count(*) lots, round(sum(weight_kg), 1) kg from l group by outcome) x using (outcome)
  ),
  cells as (
    select coalesce(jsonb_agg(jsonb_build_object('lat', c.lat, 'lng', c.lng, 'lots', c.lots, 'kg', c.kg)
                              order by c.kg desc), '[]'::jsonb) as j,
           coalesce(sum(c.lots), 0) as shown
    from (
      select round(round(lat / v_cell) * v_cell, 6) lat, round(round(lng / v_cell) * v_cell, 6) lng,
             count(*) lots, round(sum(weight_kg), 1) kg
      from l
      where lat is not null
      group by 1, 2
      having count(distinct seller_id) >= v_min_sell
    ) c
  ),
  wards as (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', w.id, 'name', w.name, 'name_hi', w.name_hi, 'lat', w.lat, 'lng', w.lng,
             'lots', coalesce(x.lots, 0), 'kg', coalesce(x.kg, 0), 'kg_formal', coalesce(x.kg_formal, 0),
             'cable_unburnt_kg', coalesce(x.cable, 0),
             'open_reports', (select count(*) from public.citizen_reports r
                              where r.ward_id = w.id and r.status = 'open' and r.created_at >= v_since))
             order by coalesce(x.kg, 0) desc), '[]'::jsonb) as j
    from public.wards w
    left join (
      select ward_id, count(*) lots, round(sum(weight_kg), 1) kg,
             round(coalesce(sum(weight_kg) filter (where done), 0), 1) kg_formal,
             round(coalesce(sum((impact ->> 'cable_unburnt_kg')::numeric) filter (where done), 0), 1) cable
      from l group by ward_id
    ) x on x.ward_id = w.id
  ),
  weekly as (
    select coalesce(jsonb_agg(jsonb_build_object('week', wk, 'category', category, 'kg', kg)
                              order by wk, category), '[]'::jsonb) as j
    from (
      select to_char(date_trunc('week', created_at at time zone 'Asia/Kolkata'), 'YYYY-MM-DD') wk,
             category, round(sum(weight_kg), 1) kg
      from l group by 1, 2
    ) x
  ),
  by_category as (
    select coalesce(jsonb_agg(jsonb_build_object('category', category, 'lots', lots, 'kg', kg) order by kg desc), '[]'::jsonb) as j
    from (select category, count(*) lots, round(sum(weight_kg), 1) kg from l group by category) x
  ),
  reports as (
    select jsonb_build_object(
      'open', count(*) filter (where status = 'open'),
      'action_taken', count(*) filter (where status = 'action_taken'),
      'burning', count(*) filter (where kind = 'burning'),
      'dumping', count(*) filter (where kind = 'dumping')) as j
    from public.citizen_reports where created_at >= v_since
  )
  select jsonb_build_object(
    'generated_at', now(),
    'days', p_days,
    'impact_label', 'ESTIMATE',
    'totals', (select j from totals),
    'outcomes', (select j from outcomes),
    'cells', (select j from cells),
    'wards', (select j from wards),
    'weekly', (select j from weekly),
    'by_category', (select j from by_category),
    'reports', (select j from reports),
    'privacy', jsonb_build_object('cell_deg', v_cell, 'min_sellers_per_cell', v_min_sell))
  into v_result;

  -- Lots on the map vs lots in total: the rest sit in cells too small to show.
  return v_result || jsonb_build_object('cells_hidden_lots',
    (v_result #>> '{totals,lots}')::int
    - coalesce((select sum((c ->> 'lots')::int) from jsonb_array_elements(v_result -> 'cells') c), 0));
end $$;

-- ---------------------------------------------------------------- citizen reports
-- Public, no login. Rate limit: report_rate_limit_per_hour per caller, keyed
-- on a hash of the caller's IP (from the API gateway's X-Forwarded-For) or,
-- when that is missing, on the browser's random client id. The raw IP is
-- never stored.
create or replace function public.submit_citizen_report(
  p_kind text, p_lat numeric, p_lng numeric, p_note text default null,
  p_photo_path text default null, p_client_id text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare
  v_headers jsonb;
  v_ip      text;
  v_key     text;
  v_area    jsonb;
  v_lat     numeric;
  v_lng     numeric;
  v_id      uuid;
  v_ward    text;
begin
  if p_kind not in ('burning', 'dumping') or p_lat is null or p_lng is null
     or char_length(coalesce(p_note, '')) > 500
     or (p_photo_path is not null and p_photo_path !~ '^reports/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$')
     or (p_client_id is not null and p_client_id !~ '^[0-9a-f-]{36}$') then
    raise exception using errcode = 'DH005', message = 'invalid_input';
  end if;

  v_lat := round(p_lat, 5);
  v_lng := round(p_lng, 5);
  select value into v_area from public.app_settings where key = 'report_area';
  if v_area is not null and (v_lat not between (v_area ->> 'lat_min')::numeric and (v_area ->> 'lat_max')::numeric
                          or v_lng not between (v_area ->> 'lng_min')::numeric and (v_area ->> 'lng_max')::numeric) then
    raise exception using errcode = 'DH009', message = 'outside_area';
  end if;

  begin
    v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    v_headers := null;
  end;
  v_ip := nullif(trim(split_part(coalesce(v_headers ->> 'x-forwarded-for', ''), ',', 1)), '');
  v_key := case when v_ip is not null then 'ip:' || v_ip
                when p_client_id is not null then 'client:' || p_client_id
                else 'anon' end;
  v_key := encode(sha256(convert_to('dhatu-report-v1|' || v_key, 'UTF8')), 'hex');

  -- Serialise reports from the same caller so the count below is exact.
  perform pg_advisory_xact_lock(hashtext(v_key));
  if (select count(*) from public.citizen_reports
      where ip_hash = v_key and created_at > now() - interval '1 hour')
     >= public.setting_num('report_rate_limit_per_hour', 5) then
    raise exception using errcode = 'DH006', message = 'rate_limited';
  end if;

  v_ward := public.nearest_ward(v_lat, v_lng);
  insert into public.citizen_reports (kind, lat, lng, ward_id, photo_path, note, ip_hash)
  values (p_kind::public.report_kind, v_lat, v_lng, v_ward, p_photo_path, nullif(trim(p_note), ''), v_key)
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'ref', upper(substr(v_id::text, 1, 8)), 'ward_id', v_ward);
end $$;

-- An officer marks a report "action taken" with a short note.
create or replace function public.mark_report_action(p_report_id uuid, p_note text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  r public.citizen_reports;
begin
  if public.my_role() is distinct from 'officer' then
    raise exception using errcode = 'DH004', message = 'not_allowed';
  end if;
  if char_length(coalesce(trim(p_note), '')) not between 1 and 500 then
    raise exception using errcode = 'DH005', message = 'invalid_input';
  end if;
  update public.citizen_reports
  set status = 'action_taken', action_note = trim(p_note), acted_by = auth.uid(), acted_at = now()
  where id = p_report_id and status = 'open'
  returning * into r;
  if not found then
    raise exception using errcode = 'DH003', message = 'report_unavailable';
  end if;
  return jsonb_build_object('id', r.id, 'status', r.status, 'acted_at', r.acted_at);
end $$;

-- Officers read reports without the caller hash.
revoke select on public.citizen_reports from authenticated;
grant select (id, kind, lat, lng, ward_id, photo_path, note, status, action_note, acted_by, acted_at, created_at)
  on public.citizen_reports to authenticated;

-- ---------------------------------------------------------------- grants
revoke execute on function
  public.city_dashboard(int),
  public.submit_citizen_report(text, numeric, numeric, text, text, text),
  public.mark_report_action(uuid, text)
from public, anon, authenticated;

grant execute on function public.city_dashboard(int) to authenticated;
grant execute on function public.submit_citizen_report(text, numeric, numeric, text, text, text) to anon, authenticated;
grant execute on function public.mark_report_action(uuid, text) to authenticated;
grant execute on all functions in schema public to service_role;
