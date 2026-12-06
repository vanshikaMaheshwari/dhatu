-- Server-side business rules.
--
-- Error contract: functions raise custom SQLSTATEs (DH001...) with a short
-- machine message. The client maps the code to a friendly, translated message
-- (src/lib/errors.ts) and never shows raw database text.
--   DH001 bid_below_floor      DH002 not_approved_business  DH003 lot_unavailable
--   DH004 not_allowed          DH005 invalid_input          DH006 rate_limited
--   DH007 not_demo             DH008 own_lot

-- ---------------------------------------------------------------- signup
-- New auth users get a profile. Self-service roles only: worker, recycler,
-- repairer. Officer / auditor are assigned by an admin (service role).
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_role public.user_role;
  v_lang text;
begin
  v_role := case v_meta ->> 'role'
              when 'recycler' then 'recycler'::public.user_role
              when 'repairer' then 'repairer'::public.user_role
              else 'worker'::public.user_role
            end;
  v_lang := case when v_meta ->> 'lang' in ('en', 'hi', 'bn', 'ta', 'te', 'mr', 'ur')
                 then v_meta ->> 'lang' else 'hi' end;

  insert into public.profiles (id, role, display_name, phone, lang)
  values (new.id, v_role, left(v_meta ->> 'display_name', 100), left(v_meta ->> 'phone', 20), v_lang)
  on conflict (id) do nothing;

  if v_role in ('recycler', 'repairer') then
    insert into public.businesses (profile_id, kind, org_name, cpcb_reg_no, accepts_batteries)
    values (
      new.id,
      case when v_role = 'repairer' then 'repairer'::public.business_kind
           when v_meta ->> 'business_kind' = 'refurbisher' then 'refurbisher'::public.business_kind
           else 'recycler'::public.business_kind end,
      coalesce(nullif(left(trim(v_meta ->> 'org_name'), 200), ''), 'Unnamed business'),
      nullif(left(trim(v_meta ->> 'cpcb_reg_no'), 50), ''),
      coalesce(v_meta ->> 'accepts_batteries', 'false') in ('true', 't', '1')
    )
    on conflict (profile_id) do nothing;  -- status defaults to 'pending' until an auditor approves
  end if;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- safety checklist
-- SAFE HANDLING and PRE-SORTING only. Never dismantling steps.
-- Mirrored in src/shared/safety.ts (keep in sync; tests compare them).
create or replace function public.required_checklist(p_category text)
returns text[]
language sql stable security definer set search_path = public, pg_temp
as $$
  select array_remove(array[
    'devices_intact',
    'no_burning',
    case when c.has_screen and c.slug <> 'crt_tv' then 'screen_unbroken' end,
    case when c.slug = 'crt_tv' then 'crt_unbroken' end,
    case when c.has_battery then 'battery_checked' end,
    case when c.is_battery then 'terminals_taped' end,
    case when c.is_battery then 'stored_cool_dry' end,
    case when c.slug = 'cable' then 'cables_unburnt' end
  ], null)
  from public.categories c where c.slug = p_category
$$;

-- ---------------------------------------------------------------- route (waste hierarchy)
create or replace function public.recommend_route(p_category text, p_is_working boolean, p_is_repairable boolean)
returns public.lot_route
language sql stable security definer set search_path = public, pg_temp
as $$
  select case
           when p_is_working and c.reusable then 'reuse'::public.lot_route
           when p_is_repairable and c.repairable then 'repair'::public.lot_route
           else 'recycle'::public.lot_route
         end
  from public.categories c where c.slug = p_category
$$;

-- ---------------------------------------------------------------- pricing
-- Working + reusable: buyback table (model row, else category row) x condition factor x quantity.
-- Otherwise: scrap = weight x sum(composition x material rate) x scrap_value_share.
-- Mirrored in src/shared/pricing.ts (tests compare them).
create or replace function public.estimate_price(
  p_category text, p_model_id int, p_is_working boolean, p_condition text,
  p_weight_kg numeric, p_quantity int)
returns table (estimate_inr numeric, method public.pricing_method)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v_price  numeric;
  v_factor numeric;
  v_per_kg numeric;
begin
  if p_is_working and exists (select 1 from public.categories where slug = p_category and reusable) then
    if p_model_id is not null then
      select rp.price_good_inr into v_price
      from public.resale_prices rp
      join public.device_models dm on dm.id = rp.model_id
      where rp.model_id = p_model_id and dm.category = p_category;
    end if;
    if v_price is null then
      select rp.price_good_inr into v_price from public.resale_prices rp where rp.category = p_category;
    end if;
    if v_price is not null then
      select (s.value ->> coalesce(p_condition, 'fair'))::numeric into v_factor
      from public.app_settings s where s.key = 'condition_factors';
      return query select round(v_price * coalesce(v_factor, 0.7) * greatest(coalesce(p_quantity, 1), 1)),
                          'resale'::public.pricing_method;
      return;
    end if;
  end if;

  select sum(c.kg_per_kg * m.inr_per_kg) into v_per_kg
  from public.composition c join public.material_rates m on m.material = c.material
  where c.category = p_category;

  return query select round(coalesce(v_per_kg, 0) * coalesce(p_weight_kg, 0)
                            * public.setting_num('scrap_value_share', 0.7)),
                      'scrap'::public.pricing_method;
end $$;

-- ---------------------------------------------------------------- geography
-- Nearest ward centre within ~5 km (approximate; wards are centre points, not polygons).
create or replace function public.nearest_ward(p_lat numeric, p_lng numeric)
returns text
language sql stable security definer set search_path = public, pg_temp
as $$
  select w.id
  from public.wards w
  where p_lat is not null and p_lng is not null
    and power((w.lat - p_lat)::float8, 2)
        + power(((w.lng - p_lng)::float8 * cos(radians(p_lat::float8))), 2) < 0.0025
  order by power((w.lat - p_lat)::float8, 2)
           + power(((w.lng - p_lng)::float8 * cos(radians(p_lat::float8))), 2)
  limit 1
$$;

-- ---------------------------------------------------------------- tamper-evident record
-- record_hash = SHA-256( prev_hash || canonical_json(lot) || photo_sha256[0] || photo_sha256[1] ... )
-- Canonical JSON: keys sorted, no whitespace, decimals as fixed-scale strings,
-- timestamps as ISO-8601 UTC with milliseconds. Mirrored in src/shared/canonical.ts.
-- Each seller has their own chain starting from 64 zeros.
create or replace function public.lot_canonical_json(l public.lots)
returns text
language sql stable set search_path = public, pg_temp
as $$
  select '{'
    || '"category":' || to_json(l.category)::text
    || ',"chain_seq":' || l.chain_seq::text
    || ',"created_at":' || to_json(to_char(l.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))::text
    || ',"fair_estimate_inr":' || to_json(l.fair_estimate_inr::text)::text
    || ',"id":' || to_json(l.id::text)::text
    || ',"is_hazardous":' || case when l.is_hazardous then 'true' else 'false' end
    || ',"is_working":' || case when l.is_working then 'true' else 'false' end
    || ',"lat":' || coalesce(to_json(l.lat::text)::text, 'null')
    || ',"lng":' || coalesce(to_json(l.lng::text)::text, 'null')
    || ',"model_text":' || coalesce(to_json(l.model_text)::text, 'null')
    || ',"quantity":' || l.quantity::text
    || ',"route":' || to_json(l.route::text)::text
    || ',"seller_id":' || to_json(l.seller_id::text)::text
    || ',"ward_id":' || coalesce(to_json(l.ward_id)::text, 'null')
    || ',"weight_kg":' || to_json(l.weight_kg::text)::text
    || '}'
$$;

create or replace function public.lot_record_hash(l public.lots, p_prev_hash text)
returns text
language sql stable set search_path = public, pg_temp
as $$
  select encode(sha256(convert_to(
           p_prev_hash || public.lot_canonical_json(l) || array_to_string(l.photo_sha256, ''),
           'UTF8')), 'hex')
$$;

-- Internal: append a lot to its seller's chain. Row lock on the chain head
-- serialises concurrent lot creation per seller.
create or replace function public._chain_lot(p_lot_id uuid)
returns text
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  l public.lots;
  h public.chain_heads;
  v_hash text;
begin
  select * into l from public.lots where id = p_lot_id for update;
  insert into public.chain_heads (seller_id, last_seq, last_hash)
  values (l.seller_id, 0, repeat('0', 64))
  on conflict (seller_id) do nothing;
  select * into h from public.chain_heads where seller_id = l.seller_id for update;

  update public.lots set chain_seq = h.last_seq + 1, prev_hash = h.last_hash
  where id = p_lot_id returning * into l;

  v_hash := public.lot_record_hash(l, h.last_hash);
  update public.lots set record_hash = v_hash where id = p_lot_id;
  update public.chain_heads set last_seq = l.chain_seq, last_hash = v_hash where seller_id = l.seller_id;
  return v_hash;
end $$;

-- ---------------------------------------------------------------- create_lot
-- The only way to create a lot. The SERVER computes the fair estimate, route,
-- hazard tags and checklist completeness, so a client cannot inflate the
-- estimate that the 80% bid floor is based on.
create or replace function public.create_lot(p jsonb)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_uid        uuid := auth.uid();
  v_cat        public.categories;
  v_model_id   int;
  v_model_text text;
  v_working    boolean;
  v_repairable boolean;
  v_condition  text;
  v_weight     numeric;
  v_qty        int;
  v_lat        numeric;
  v_lng        numeric;
  v_checklist  jsonb;
  v_complete   boolean;
  v_photos     jsonb;
  v_hashes     text[];
  v_price      numeric;
  v_method     public.pricing_method;
  v_route      public.lot_route;
  v_id         uuid;
  v_hash       text;
  ph           jsonb;
begin
  if v_uid is null or public.my_role() is distinct from 'worker' then
    raise exception using errcode = 'DH004', message = 'not_allowed';
  end if;

  select * into v_cat from public.categories where slug = p ->> 'category';
  if not found then
    raise exception using errcode = 'DH005', message = 'invalid_category';
  end if;

  begin
    v_working    := coalesce((p ->> 'is_working')::boolean, false);
    v_repairable := coalesce((p ->> 'is_repairable')::boolean, false) and not v_working;
    v_weight     := round((p ->> 'weight_kg')::numeric, 3);
    v_qty        := coalesce((p ->> 'quantity')::int, 1);
    v_lat        := round((p ->> 'lat')::numeric, 6);
    v_lng        := round((p ->> 'lng')::numeric, 6);
    v_model_id   := nullif(p ->> 'model_id', '')::int;
  exception when others then
    raise exception using errcode = 'DH005', message = 'invalid_input';
  end;

  if v_weight is null or v_weight <= 0 or v_weight > 5000
     or v_qty < 1 or v_qty > 10000
     or (v_lat is null) <> (v_lng is null)
     or v_lat not between -90 and 90 or v_lng not between -180 and 180 then
    raise exception using errcode = 'DH005', message = 'invalid_input';
  end if;

  if v_model_id is not null
     and not exists (select 1 from public.device_models where id = v_model_id and category = v_cat.slug) then
    v_model_id := null;
  end if;
  v_model_text := left(coalesce(nullif(trim(p ->> 'model_text'), ''),
                                (select name from public.device_models where id = v_model_id),
                                v_cat.name), 120);
  v_condition := case when p ->> 'condition' in ('good', 'fair', 'poor') then p ->> 'condition' end;

  v_checklist := case when jsonb_typeof(p -> 'checklist') = 'object' then p -> 'checklist' else '{}'::jsonb end;
  v_complete := not exists (
    select 1 from unnest(public.required_checklist(v_cat.slug)) k
    where (v_checklist ->> k) is distinct from 'true');

  v_photos := case when jsonb_typeof(p -> 'photos') = 'array' then p -> 'photos' else '[]'::jsonb end;
  if jsonb_array_length(v_photos) > 6 then
    raise exception using errcode = 'DH005', message = 'too_many_photos';
  end if;
  for ph in select * from jsonb_array_elements(v_photos) loop
    if coalesce(ph ->> 'path', '') not like v_uid::text || '/%'
       or coalesce(ph ->> 'sha256', '') !~ '^[0-9a-f]{64}$'
       or (ph ? 'phash' and ph ->> 'phash' is not null and ph ->> 'phash' !~ '^[0-9a-f]{16}$') then
      raise exception using errcode = 'DH005', message = 'invalid_photo';
    end if;
  end loop;
  select coalesce(array_agg(e ->> 'sha256' order by e ->> 'sha256'), '{}') into v_hashes
  from jsonb_array_elements(v_photos) e;

  select e.estimate_inr, e.method into v_price, v_method
  from public.estimate_price(v_cat.slug, v_model_id, v_working, v_condition, v_weight, v_qty) e;
  v_route := public.recommend_route(v_cat.slug, v_working, v_repairable);

  insert into public.lots (
    seller_id, category, model_id, model_text, is_working, is_repairable, condition,
    weight_kg, quantity, fair_estimate_inr, pricing_method, route, is_hazardous, is_battery,
    checklist, checklist_complete, lat, lng, ward_id, cable_unburnt_kg, photo_sha256)
  values (
    v_uid, v_cat.slug, v_model_id, v_model_text, v_working, v_repairable, v_condition,
    v_weight, v_qty, v_price, v_method, v_route, v_cat.is_hazardous, v_cat.is_battery,
    v_checklist, v_complete, v_lat, v_lng, public.nearest_ward(v_lat, v_lng),
    case when v_cat.slug = 'cable' then v_weight else 0 end, v_hashes)
  returning id into v_id;

  insert into public.lot_photos (lot_id, storage_path, sha256, phash, kind)
  select v_id, e ->> 'path', e ->> 'sha256', e ->> 'phash',
         case when e ->> 'kind' in ('main', 'label') then e ->> 'kind' else 'main' end
  from jsonb_array_elements(v_photos) e;

  v_hash := public._chain_lot(v_id);

  return jsonb_build_object(
    'id', v_id, 'record_hash', v_hash, 'fair_estimate_inr', v_price,
    'pricing_method', v_method, 'route', v_route,
    'is_hazardous', v_cat.is_hazardous, 'checklist_complete', v_complete);
end $$;

-- ---------------------------------------------------------------- auditor: review businesses
create or replace function public.review_business(
  p_profile_id uuid, p_status public.verification_status,
  p_accepts_batteries boolean default null, p_is_fallback boolean default null)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if public.my_role() is distinct from 'auditor' then
    raise exception using errcode = 'DH004', message = 'not_allowed';
  end if;
  update public.businesses
  set status = p_status,
      accepts_batteries = coalesce(p_accepts_batteries, accepts_batteries),
      is_fallback = coalesce(p_is_fallback, is_fallback),
      reviewed_by = auth.uid(),
      reviewed_at = now()
  where profile_id = p_profile_id;
  if not found then
    raise exception using errcode = 'DH005', message = 'unknown_business';
  end if;
end $$;

-- ---------------------------------------------------------------- demo reset
-- Called by the client right after a demo account signs in. Undoes everything
-- that account did (and everything done to its own records) since seeding.
-- Lots created during a demo are the tail of that worker's own chain, so
-- deleting them keeps the tamper-evident chain valid.
create or replace function public.reset_demo_data()
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  me public.profiles;
begin
  select * into me from public.profiles where id = auth.uid();
  if not found or not me.is_demo then
    raise exception using errcode = 'DH007', message = 'not_demo';
  end if;

  delete from public.trades t
  where not t.is_seed and (t.seller_id = me.id or t.buyer_id = me.id);
  delete from public.repair_jobs r
  where not r.is_seed
    and (r.repairer_id = me.id or exists (select 1 from public.lots l where l.id = r.lot_id and l.seller_id = me.id));
  delete from public.bids b
  where not b.is_seed
    and (b.recycler_id = me.id or exists (select 1 from public.lots l where l.id = b.lot_id and l.seller_id = me.id));
  delete from public.lots where seller_id = me.id and not is_seed;

  -- Lots by other (non-seed) users that this account bought: back on the market.
  update public.lots
  set status = 'listed', buyer_id = null, final_price_inr = null, sold_at = null
  where not is_seed and buyer_id = me.id;

  -- Seed lots this account sold, bought, bid on or repaired: restore the seeded state.
  update public.lots l
  set status = (l.seed_snapshot ->> 'status')::public.lot_status,
      buyer_id = (l.seed_snapshot ->> 'buyer_id')::uuid,
      final_price_inr = (l.seed_snapshot ->> 'final_price_inr')::numeric,
      sold_at = (l.seed_snapshot ->> 'sold_at')::timestamptz
  where l.is_seed
    and (l.seller_id = me.id or l.buyer_id = me.id
         or (l.seed_snapshot ->> 'buyer_id')::uuid = me.id
         or exists (select 1 from public.bids b where b.lot_id = l.id and b.recycler_id = me.id)
         or exists (select 1 from public.repair_jobs r where r.lot_id = l.id and r.repairer_id = me.id));

  update public.bids b
  set status = (b.seed_snapshot ->> 'status')::public.bid_status
  where b.is_seed
    and (b.recycler_id = me.id or exists (select 1 from public.lots l where l.id = b.lot_id and l.seller_id = me.id));

  update public.repair_jobs r
  set status = (r.seed_snapshot ->> 'status')::public.repair_status,
      gear_checklist = coalesce(r.seed_snapshot -> 'gear_checklist', '{}'::jsonb),
      after_photo_path = r.seed_snapshot ->> 'after_photo_path',
      completed_at = (r.seed_snapshot ->> 'completed_at')::timestamptz
  where r.is_seed
    and (r.repairer_id = me.id or exists (select 1 from public.lots l where l.id = r.lot_id and l.seller_id = me.id));

  update public.bulk_pickups
  set status = (seed_snapshot ->> 'status')::public.pickup_status,
      certificate_no = seed_snapshot ->> 'certificate_no'
  where is_seed and assigned_worker_id = me.id;

  -- Rewind this seller's chain head to their last remaining lot.
  update public.chain_heads h
  set last_seq  = coalesce((select max(chain_seq) from public.lots where seller_id = me.id), 0),
      last_hash = coalesce((select record_hash from public.lots where seller_id = me.id
                            order by chain_seq desc limit 1), repeat('0', 64))
  where h.seller_id = me.id;

  if me.role = 'officer' then
    update public.citizen_reports
    set status = (seed_snapshot ->> 'status')::public.report_status,
        action_note = seed_snapshot ->> 'action_note',
        acted_by = (seed_snapshot ->> 'acted_by')::uuid,
        acted_at = (seed_snapshot ->> 'acted_at')::timestamptz
    where is_seed;
    update public.citizen_reports
    set status = 'open', action_note = null, acted_by = null, acted_at = null
    where not is_seed and acted_by = me.id;
  end if;

  if me.role = 'auditor' then
    update public.flags
    set status = (seed_snapshot ->> 'status')::public.review_status,
        reviewed_by = (seed_snapshot ->> 'reviewed_by')::uuid,
        reviewed_at = (seed_snapshot ->> 'reviewed_at')::timestamptz
    where is_seed;
    update public.flags set status = 'open', reviewed_by = null, reviewed_at = null
    where not is_seed and reviewed_by = me.id;
    update public.businesses
    set status = (seed_snapshot ->> 'status')::public.verification_status,
        accepts_batteries = (seed_snapshot ->> 'accepts_batteries')::boolean,
        is_fallback = (seed_snapshot ->> 'is_fallback')::boolean,
        reviewed_by = null, reviewed_at = null
    where is_seed;
    perform public.seed_reference();  -- restore price and impact tables
  end if;
end $$;

-- ---------------------------------------------------------------- grants
revoke execute on function
  public.handle_new_user(), public.required_checklist(text),
  public.recommend_route(text, boolean, boolean),
  public.estimate_price(text, int, boolean, text, numeric, int),
  public.nearest_ward(numeric, numeric),
  public.lot_canonical_json(public.lots), public.lot_record_hash(public.lots, text),
  public._chain_lot(uuid), public.create_lot(jsonb),
  public.review_business(uuid, public.verification_status, boolean, boolean),
  public.reset_demo_data()
from public, anon, authenticated;

grant execute on function
  public.required_checklist(text), public.recommend_route(text, boolean, boolean),
  public.estimate_price(text, int, boolean, text, numeric, int),
  public.nearest_ward(numeric, numeric),
  public.lot_canonical_json(public.lots), public.lot_record_hash(public.lots, text)
to anon, authenticated;

grant execute on function
  public.create_lot(jsonb),
  public.review_business(uuid, public.verification_status, boolean, boolean),
  public.reset_demo_data()
to authenticated;

grant execute on all functions in schema public to service_role;
