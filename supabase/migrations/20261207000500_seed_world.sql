-- public.seed_world(people): builds the demo world for Delhi.
--
-- Called by `npm run seed` (scripts/seed.ts) with the service-role key after it
-- has created the auth users. WIPES all transactional data (lots, bids,
-- trades, flags, reports, pickups) and regenerates it deterministically
-- (setseed). This is a DEMO database: never run it against real data.
--
-- p_people: [{ id, role, display_name, home_ward, lang, is_demo,
--              business?: { kind, org_name, cpcb_reg_no, status, accepts_batteries, is_fallback } }]

create or replace function public.seed_world(p_people jsonb)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $fn$
declare
  person      jsonb;
  biz         jsonb;
  v_ward      public.wards;
  w           public.profiles;
  v_cat       public.categories;
  v_cats      text[] := array['phone','phone','phone','phone','phone','phone','charger','charger','charger',
                              'cable','cable','cable','cable','laptop','laptop','battery_li','battery_li',
                              'small_appliance','small_appliance','small_appliance','feature_phone',
                              'feature_phone','tablet','desktop_pc','crt_tv'];
  v_n         int;
  v_slug      text;
  i           int;
  v_kind      text;
  v_age_days  float8;
  v_created   timestamptz;
  v_working   boolean;
  v_repair    boolean;
  v_model_id  int;
  v_model     text;
  v_cond      text;
  v_qty       int;
  v_weight    numeric;
  v_outlier   boolean;
  v_far       boolean;
  v_lat       numeric;
  v_lng       numeric;
  v_far_ward  public.wards;
  v_required  text[];
  v_checklist jsonb;
  v_missing   text;
  v_sha       text;
  v_phash     text;
  v_prev_sha  text;
  v_prev_ph   text;
  v_prev_lot  uuid;
  v_dup       boolean;
  v_price     numeric;
  v_method    public.pricing_method;
  v_route     public.lot_route;
  v_id        uuid;
  v_bidder    record;
  v_best      numeric;
  v_best_id   uuid;
  v_best_by   uuid;
  v_amount    numeric;
  v_sold_at   timestamptz;
  v_buyer     uuid;
  v_fallback  uuid;
  v_repairer  uuid;
  v_officer   uuid;
  v_demo_wkr  uuid;
  v_lots      int := 0;
  r           record;
  v_burn_notes text[] := array[
    'Cable burning behind the market at night',
    'Smoke from burning wires near the drain',
    'Open burning of plastic casings, strong smell'];
  v_dump_notes text[] := array[
    'Pile of broken TVs dumped on the roadside',
    'Batteries and boards dumped in an empty plot',
    'E-waste sacks dumped near the school wall'];
  v_act_notes text[] := array[
    'Team visited. Fire put out and site cleared.',
    'Waste lifted by sanitation team. Warning issued.',
    'Area inspected. Collection drive planned for this lane.'];
begin
  perform setseed(0.42);
  perform public.seed_reference();

  -- -------------------------------------------------------------- wipe (demo DB only)
  delete from public.flags where true;
  delete from public.trades where true;
  delete from public.bids where true;
  delete from public.repair_jobs where true;
  delete from public.lot_photos where true;
  delete from public.lots where true;
  delete from public.chain_heads where true;
  delete from public.citizen_reports where true;
  delete from public.bulk_pickups where true;

  -- -------------------------------------------------------------- people
  for person in select value from jsonb_array_elements(p_people) order by value ->> 'display_name' loop
    select * into v_ward from public.wards where id = person ->> 'home_ward';
    insert into public.profiles (id, role, display_name, lang, is_demo, home_ward_id, home_lat, home_lng)
    values (
      (person ->> 'id')::uuid,
      (person ->> 'role')::public.user_role,
      person ->> 'display_name',
      coalesce(person ->> 'lang', 'hi'),
      coalesce((person ->> 'is_demo')::boolean, false),
      v_ward.id,
      case when v_ward.id is not null then round((v_ward.lat + (random() - 0.5) * 0.006)::numeric, 6) end,
      case when v_ward.id is not null then round((v_ward.lng + (random() - 0.5) * 0.006)::numeric, 6) end)
    on conflict (id) do update set
      role = excluded.role, display_name = excluded.display_name, lang = excluded.lang,
      is_demo = excluded.is_demo, home_ward_id = excluded.home_ward_id,
      home_lat = excluded.home_lat, home_lng = excluded.home_lng;

    biz := person -> 'business';
    if biz is not null then
      insert into public.businesses (profile_id, kind, org_name, cpcb_reg_no, status, accepts_batteries,
                                     is_fallback, is_seed, seed_snapshot)
      values (
        (person ->> 'id')::uuid,
        (biz ->> 'kind')::public.business_kind,
        biz ->> 'org_name',
        biz ->> 'cpcb_reg_no',
        coalesce(biz ->> 'status', 'approved')::public.verification_status,
        coalesce((biz ->> 'accepts_batteries')::boolean, false),
        coalesce((biz ->> 'is_fallback')::boolean, false),
        true,
        jsonb_build_object('status', coalesce(biz ->> 'status', 'approved'),
                           'accepts_batteries', coalesce((biz ->> 'accepts_batteries')::boolean, false),
                           'is_fallback', coalesce((biz ->> 'is_fallback')::boolean, false)))
      on conflict (profile_id) do update set
        kind = excluded.kind, org_name = excluded.org_name, cpcb_reg_no = excluded.cpcb_reg_no,
        status = excluded.status, accepts_batteries = excluded.accepts_batteries,
        is_fallback = excluded.is_fallback, is_seed = true, seed_snapshot = excluded.seed_snapshot,
        reviewed_by = null, reviewed_at = null;
    else
      delete from public.businesses where profile_id = (person ->> 'id')::uuid;
    end if;
  end loop;

  select b.profile_id into v_fallback from public.businesses b
  where b.is_fallback and b.status = 'approved' order by b.org_name limit 1;
  select b.profile_id into v_repairer from public.businesses b join public.profiles p on p.id = b.profile_id
  where b.kind = 'repairer' and b.status = 'approved' order by p.is_demo desc, b.org_name limit 1;
  select id into v_officer from public.profiles where role = 'officer' order by is_demo desc limit 1;
  select id into v_demo_wkr from public.profiles where role = 'worker' and is_demo limit 1;

  -- -------------------------------------------------------------- lots
  for w in
    select pr.* from public.profiles pr
    where pr.role = 'worker'
      and pr.id in (select (e ->> 'id')::uuid from jsonb_array_elements(p_people) e)
    order by pr.display_name
  loop
    v_n := case when w.is_demo then 9 else 10 + floor(random() * 9)::int end;

    for i in 1..v_n loop
      -- Decide outcome and age first. The demo worker gets a fixed, demo-friendly mix:
      -- 3 fresh listed lots with live bids + 1 listed lot with no bids past the fallback window.
      if w.is_demo and i = v_n then
        v_kind := 'listed_none'; v_age_days := 0.25;
        select * into v_cat from public.categories where slug = 'phone';
      elsif w.is_demo and i >= v_n - 3 then
        v_kind := 'listed_bids'; v_age_days := 0.05 + random() * 0.5;
        select * into v_cat from public.categories
        where slug = (array['battery_li', 'laptop', 'cable'])[v_n - i];
      else
        v_age_days := case when not w.is_demo and random() < 0.15 then random() * 2.5
                           else 3 + random() * 177 end;
        v_kind := null;
        v_slug := v_cats[1 + floor(random() * array_length(v_cats, 1))::int];  -- pick once, not per row
        select * into v_cat from public.categories where slug = v_slug;
      end if;
      v_created := date_trunc('milliseconds', now() - make_interval(secs => v_age_days * 86400));

      if w.is_demo and v_kind is not null then
        v_working := false; v_repair := false;
      else
        v_working := v_cat.reusable and random() < case when v_cat.slug in ('phone', 'laptop', 'tablet', 'feature_phone')
                                                        then 0.35 else 0.2 end;
        v_repair := not v_working and v_cat.repairable and random() < 0.4;
      end if;

      v_model_id := null; v_model := null;
      if random() < 0.85 then
        select dm.id, dm.name into v_model_id, v_model
        from public.device_models dm where dm.category = v_cat.slug order by random() limit 1;
      end if;
      v_model := coalesce(v_model, v_cat.name);
      v_cond := (array['good', 'fair', 'fair', 'poor'])[1 + floor(random() * 4)::int];

      v_qty := case v_cat.slug
                 when 'charger' then 3 + floor(random() * 15)::int
                 when 'battery_li' then 4 + floor(random() * 25)::int
                 when 'phone' then 1 + floor(random() * 3)::int
                 when 'feature_phone' then 2 + floor(random() * 8)::int
                 when 'small_appliance' then 1 + floor(random() * 3)::int
                 else 1 end;
      v_weight := round(((v_cat.typical_kg_min + random() * (v_cat.typical_kg_max - v_cat.typical_kg_min)) * v_qty)::numeric, 3);
      v_outlier := not w.is_demo and random() < 0.05;
      if v_outlier then v_weight := round(v_weight * 9, 3); end if;

      v_far := not w.is_demo and random() < 0.05;
      if v_far then
        select * into v_far_ward from public.wards
        where id = case when w.home_ward_id = 'nehru_place' then 'mustafabad' else 'nehru_place' end;
        v_lat := round((v_far_ward.lat + (random() - 0.5) * 0.01)::numeric, 6);
        v_lng := round((v_far_ward.lng + (random() - 0.5) * 0.01)::numeric, 6);
      else
        v_lat := round((w.home_lat + (random() - 0.5) * 0.016)::numeric, 6);
        v_lng := round((w.home_lng + (random() - 0.5) * 0.016)::numeric, 6);
      end if;

      v_required := public.required_checklist(v_cat.slug);
      select coalesce(jsonb_object_agg(k, true), '{}'::jsonb) into v_checklist from unnest(v_required) k;
      v_missing := null;
      if not w.is_demo and random() < 0.08 then
        v_missing := v_required[array_length(v_required, 1)];
        v_checklist := v_checklist || jsonb_build_object(v_missing, false);
      end if;

      v_id := gen_random_uuid();
      v_dup := not w.is_demo and v_prev_sha is not null and random() < 0.03;
      if v_dup then
        v_sha := v_prev_sha; v_phash := v_prev_ph;
      else
        v_sha := encode(sha256(convert_to('dhatu-seed-photo-' || v_id::text, 'UTF8')), 'hex');
        v_phash := substr(md5(v_id::text), 1, 16);
      end if;

      select e.estimate_inr, e.method into v_price, v_method
      from public.estimate_price(v_cat.slug, v_model_id, v_working, v_cond, v_weight, v_qty) e;
      v_route := public.recommend_route(v_cat.slug, v_working, v_repair);

      if v_kind is null then
        if v_age_days < 3 then
          v_kind := case when random() < 0.7 then 'listed_bids' else 'listed_none' end;
        else
          v_kind := case
                      when random() < 0.62 then 'sold_bid'
                      when random() < 0.35 then 'sold_fallback'
                      when random() < 0.6 and v_route in ('reuse', 'repair') then 'refurbished'
                      when random() < 0.5 then 'listed_none'
                      else 'sold_bid' end;
        end if;
      end if;

      insert into public.lots (
        id, seller_id, category, model_id, model_text, is_working, is_repairable, condition,
        weight_kg, quantity, fair_estimate_inr, pricing_method, route, is_hazardous, is_battery,
        checklist, checklist_complete, lat, lng, ward_id, status, listed_at, created_at,
        cable_unburnt_kg, photo_sha256, is_seed)
      values (
        v_id, w.id, v_cat.slug, v_model_id, v_model, v_working, v_repair, v_cond,
        v_weight, v_qty, v_price, v_method, v_route, v_cat.is_hazardous, v_cat.is_battery,
        v_checklist, v_missing is null, v_lat, v_lng, public.nearest_ward(v_lat, v_lng), 'listed',
        v_created, v_created, case when v_cat.slug = 'cable' then v_weight else 0 end,
        array[v_sha], true);
      v_lots := v_lots + 1;

      insert into public.lot_photos (lot_id, storage_path, sha256, phash, kind)
      values (v_id, 'seed/' || v_cat.slug || '.jpg', v_sha, v_phash, 'main');

      -- ---------------------------------------------------- auditor flags
      if v_outlier then
        insert into public.flags (lot_id, kind, details, status, is_seed, created_at)
        values (v_id, 'weight_outlier',
                jsonb_build_object('weight_kg', v_weight, 'per_unit_kg', round(v_weight / v_qty, 3),
                                   'typical_max_kg', v_cat.typical_kg_max),
                (case when random() < 0.2 then 'cleared' else 'open' end)::public.review_status, true, v_created);
      end if;
      if v_far then
        insert into public.flags (lot_id, kind, details, status, is_seed, created_at)
        values (v_id, 'gps_far',
                jsonb_build_object('distance_km', round((111.0 * sqrt(power((v_lat - w.home_lat)::float8, 2)
                                     + power(((v_lng - w.home_lng)::float8 * cos(radians(w.home_lat::float8))), 2)))::numeric, 1),
                                   'home_ward', w.home_ward_id),
                'open', true, v_created);
      end if;
      if v_missing is not null then
        insert into public.flags (lot_id, kind, details, status, is_seed, created_at)
        values (v_id, 'incomplete_checklist', jsonb_build_object('missing', jsonb_build_array(v_missing)),
                'open', true, v_created);
      end if;
      if v_dup then
        insert into public.flags (lot_id, kind, details, status, is_seed, created_at)
        values (v_id, 'duplicate_photo', jsonb_build_object('matches_lot_id', v_prev_lot, 'hamming_distance', 0),
                'open', true, v_created);
      end if;
      v_prev_sha := v_sha; v_prev_ph := v_phash; v_prev_lot := v_id;

      -- ---------------------------------------------------- bids, trades, repairs
      if v_kind in ('listed_bids', 'sold_bid') then
        v_best := 0; v_best_id := null; v_best_by := null;
        for v_bidder in
          select b.profile_id from public.businesses b
          where b.status = 'approved' and not b.is_fallback
            and (not v_cat.is_battery or b.accepts_batteries)
            and ((b.kind = 'recycler' and (v_route = 'recycle' or v_age_days > 0.05))
                 or (b.kind = 'refurbisher' and v_route in ('reuse', 'repair', 'refurbish')))
          order by random()
          limit 1 + floor(random() * 3)::int
        loop
          v_amount := greatest(ceil(v_price * (0.82 + random() * 0.3)), 1);
          insert into public.bids (lot_id, recycler_id, amount_inr, status, created_at, is_seed)
          values (v_id, v_bidder.profile_id, v_amount, 'active',
                  v_created + make_interval(secs => random() * least(v_age_days, 1) * 86400 * 0.8), true)
          returning id into v_best_id;
          if v_amount > v_best then
            v_best := v_amount; v_best_by := v_bidder.profile_id;
          end if;
        end loop;

        if v_kind = 'sold_bid' and v_best_by is not null then
          v_sold_at := v_created + make_interval(secs => (0.2 + random() * 2) * 86400);
          update public.bids set status = case when recycler_id = v_best_by then 'accepted'::public.bid_status
                                               else 'rejected'::public.bid_status end
          where lot_id = v_id;
          update public.lots set status = 'sold', buyer_id = v_best_by, final_price_inr = v_best, sold_at = v_sold_at
          where id = v_id;
          insert into public.trades (lot_id, seller_id, buyer_id, price_inr, method, receipt_no, created_at, is_seed)
          values (v_id, w.id, v_best_by, v_best, 'bid',
                  'DH-' || to_char(v_sold_at, 'YYMMDD') || '-' || upper(substr(v_id::text, 1, 6)), v_sold_at, true);
        end if;

      elsif v_kind = 'sold_fallback' and v_fallback is not null then
        v_sold_at := v_created + make_interval(secs => (0.1 + random()) * 86400);
        v_amount := greatest(ceil(v_price * public.setting_num('min_bid_ratio', 0.8)), 1);
        update public.lots set status = 'sold', buyer_id = v_fallback, final_price_inr = v_amount, sold_at = v_sold_at
        where id = v_id;
        insert into public.trades (lot_id, seller_id, buyer_id, price_inr, method, receipt_no, created_at, is_seed)
        values (v_id, w.id, v_fallback, v_amount, 'fallback',
                'DH-' || to_char(v_sold_at, 'YYMMDD') || '-' || upper(substr(v_id::text, 1, 6)), v_sold_at, true);

      elsif v_kind = 'refurbished' and v_repairer is not null then
        v_sold_at := v_created + make_interval(secs => (0.5 + random() * 3) * 86400);
        v_amount := greatest(ceil(v_price * (0.85 + random() * 0.2)), 1);
        update public.lots set status = 'refurbished', buyer_id = v_repairer, final_price_inr = v_amount,
                               sold_at = v_sold_at
        where id = v_id;
        insert into public.trades (lot_id, seller_id, buyer_id, price_inr, method, receipt_no, created_at, is_seed)
        values (v_id, w.id, v_repairer, v_amount, 'repair',
                'DH-' || to_char(v_sold_at, 'YYMMDD') || '-' || upper(substr(v_id::text, 1, 6)), v_sold_at, true);
        insert into public.repair_jobs (lot_id, repairer_id, gear_checklist, status, completed_at, created_at, is_seed)
        values (v_id, v_repairer,
                '{"gloves": true, "eye_protection": true, "ventilation": true, "battery_bin": true}'::jsonb,
                'refurbished', v_sold_at + interval '2 days', v_sold_at, true);
      end if;
    end loop;
  end loop;

  -- -------------------------------------------------------------- tamper-evident chains (per seller, in time order)
  for r in select id from public.lots order by seller_id, created_at, id loop
    perform public._chain_lot(r.id);
  end loop;

  -- -------------------------------------------------------------- citizen reports
  for i in 1..14 loop
    select * into v_ward from public.wards
    where id = (array['seelampur', 'seelampur', 'mustafabad', 'shastri_park', 'jafrabad', 'welcome',
                      'mustafabad', 'krishna_nagar', 'seelampur', 'chandni_chowk', 'shastri_park',
                      'jafrabad', 'welcome', 'nehru_place'])[i];
    v_created := now() - make_interval(secs => random() * 60 * 86400);
    insert into public.citizen_reports (kind, lat, lng, ward_id, note, status, action_note, acted_by,
                                        acted_at, created_at, is_seed)
    select k.kind, round((v_ward.lat + (random() - 0.5) * 0.012)::numeric, 6), round((v_ward.lng + (random() - 0.5) * 0.012)::numeric, 6),
           v_ward.id,
           case when k.kind = 'burning' then v_burn_notes[1 + floor(random() * 3)::int]
                else v_dump_notes[1 + floor(random() * 3)::int] end,
           case when k.acted then 'action_taken'::public.report_status else 'open'::public.report_status end,
           case when k.acted then v_act_notes[1 + floor(random() * 3)::int] end,
           case when k.acted then v_officer end,
           case when k.acted then v_created + interval '1 day' end,
           v_created, true
    from (select (case when random() < 0.6 then 'burning' else 'dumping' end)::public.report_kind as kind,
                 (random() < 0.35 and v_officer is not null) as acted) k;
  end loop;

  -- -------------------------------------------------------------- bulk pickups (offices, schools, RWAs)
  insert into public.bulk_pickups (org_name, org_type, contact_name, contact_phone, address, lat, lng, ward_id,
                                   est_items, preferred_date, status, assigned_worker_id, certificate_no,
                                   created_at, is_seed)
  values
    ('Sunrise Public School (sample)', 'school', 'Office in-charge', '+91-00000-00001', 'Near main road, Seelampur',
     28.6710, 77.2701, 'seelampur', 40, current_date - 12, 'completed', v_demo_wkr,
     'HC-' || to_char(current_date - 10, 'YYMMDD') || '-0001', now() - interval '14 days', true),
    ('Yamuna Vihar RWA Block C (sample)', 'rwa', 'RWA secretary', '+91-00000-00002', 'Community hall, Block C',
     28.6930, 77.2780, null, 25, current_date + 2, 'assigned', v_demo_wkr, null, now() - interval '2 days', true),
    ('Example Tech Pvt Ltd (sample)', 'office', 'Facilities desk', '+91-00000-00003', 'Nehru Place commercial complex',
     28.5495, 77.2525, 'nehru_place', 60, current_date + 5, 'requested', null, null, now() - interval '6 hours', true);

  -- -------------------------------------------------------------- seed snapshots (used by reset_demo_data)
  update public.lots set seed_snapshot = jsonb_build_object(
    'status', status, 'buyer_id', buyer_id, 'final_price_inr', final_price_inr, 'sold_at', sold_at) where is_seed;
  update public.bids set seed_snapshot = jsonb_build_object('status', status) where is_seed;
  update public.flags set seed_snapshot = jsonb_build_object(
    'status', status, 'reviewed_by', reviewed_by, 'reviewed_at', reviewed_at) where is_seed;
  update public.citizen_reports set seed_snapshot = jsonb_build_object(
    'status', status, 'action_note', action_note, 'acted_by', acted_by, 'acted_at', acted_at) where is_seed;
  update public.repair_jobs set seed_snapshot = jsonb_build_object(
    'status', status, 'gear_checklist', gear_checklist, 'after_photo_path', after_photo_path,
    'completed_at', completed_at) where is_seed;
  update public.bulk_pickups set seed_snapshot = jsonb_build_object(
    'status', status, 'certificate_no', certificate_no) where is_seed;

  return jsonb_build_object(
    'lots', v_lots,
    'listed', (select count(*) from public.lots where status = 'listed'),
    'trades', (select count(*) from public.trades),
    'bids', (select count(*) from public.bids),
    'flags', (select count(*) from public.flags),
    'citizen_reports', (select count(*) from public.citizen_reports),
    'bulk_pickups', (select count(*) from public.bulk_pickups));
end
$fn$;

revoke execute on function public.seed_world(jsonb) from public, anon, authenticated;
grant execute on function public.seed_world(jsonb) to service_role;
