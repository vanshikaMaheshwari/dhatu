-- Pickup after a sale: where and when the buyer collects the lot.
--
-- Privacy rules:
--   * Only the seller and the buyer of a SOLD lot can read or change it.
--     Other bidders and the City Officer never see it (they keep seeing the
--     ward only). The client has no direct table access; everything goes
--     through the functions below.
--   * The exact pin and landmark are cleared once the buyer marks the lot
--     collected; only the date and time-of-day stay.
--   * Pickup details are NOT part of the lot's tamper-evident record hash.
--   * The other party's phone (profiles.phone) is shown only to the seller and
--     buyer of that lot, and only if they saved one.

create table public.lot_pickups (
  lot_id        uuid primary key references public.lots (id) on delete cascade,
  seller_id     uuid not null references public.profiles (id) on delete cascade,
  buyer_id      uuid not null references public.profiles (id) on delete cascade,
  lat           numeric(9, 6),
  lng           numeric(9, 6),
  landmark      text check (landmark is null or char_length(landmark) between 3 and 200),
  slot_date     date not null,
  slot_part     text not null check (slot_part in ('morning', 'evening')),
  status        text not null default 'scheduled' check (status in ('scheduled', 'collected')),
  collected_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check ((lat is null) = (lng is null))
);
create index lot_pickups_buyer_idx on public.lot_pickups (buyer_id, status);

alter table public.lot_pickups enable row level security;
-- No policies on purpose: no direct reads or writes for anon/authenticated.
revoke all on public.lot_pickups from public, anon, authenticated;
grant all on public.lot_pickups to service_role;

-- ---------------------------------------------------------------- helpers
-- Pickup view for one sold lot, from the caller's side (seller or buyer).
create or replace function public._pickup_json(p_lot_id uuid, p_uid uuid)
returns jsonb
language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'lot_id', l.id,
    'status', coalesce(p.status, 'none'),
    'lat', p.lat, 'lng', p.lng, 'landmark', p.landmark,
    'slot_date', p.slot_date, 'slot_part', p.slot_part,
    'collected_at', p.collected_at, 'updated_at', p.updated_at,
    'ward_name', w.name, 'ward_lat', w.lat, 'ward_lng', w.lng,
    'role', case when l.seller_id = p_uid then 'seller' else 'buyer' end,
    'other_name', case when l.seller_id = p_uid then coalesce(z.org_name, bp.display_name) else sp.display_name end,
    'other_phone', case when l.seller_id = p_uid then bp.phone else sp.phone end)
  from public.lots l
  join public.profiles sp on sp.id = l.seller_id
  left join public.profiles bp on bp.id = l.buyer_id
  left join public.businesses z on z.profile_id = l.buyer_id
  left join public.wards w on w.id = l.ward_id
  left join public.lot_pickups p on p.lot_id = l.id
  where l.id = p_lot_id
$$;

-- ---------------------------------------------------------------- read
create or replace function public.lot_pickup(p_lot_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  l public.lots;
begin
  select * into l from public.lots where id = p_lot_id;
  if not found or l.status <> 'sold' or auth.uid() is null
     or (l.seller_id is distinct from auth.uid() and l.buyer_id is distinct from auth.uid()) then
    raise exception using errcode = 'DH004', message = 'not_allowed';
  end if;
  return public._pickup_json(l.id, auth.uid());
end $$;

-- The buyer's lots to collect: not set yet / scheduled first, collected last.
create or replace function public.my_pickups()
returns jsonb
language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(
           public._pickup_json(l.id, auth.uid())
             || jsonb_build_object('category', l.category, 'weight_kg', l.weight_kg,
                                   'receipt_no', t.receipt_no, 'sold_at', l.sold_at)
           order by case coalesce(p.status, 'none') when 'scheduled' then 0 when 'none' then 1 else 2 end,
                    p.slot_date nulls last, l.sold_at desc), '[]'::jsonb)
  from public.lots l
  left join public.trades t on t.lot_id = l.id
  left join public.lot_pickups p on p.lot_id = l.id
  where auth.uid() is not null and l.buyer_id = auth.uid() and l.status = 'sold'
    and (p.status is distinct from 'collected' or p.collected_at > now() - interval '7 days')
$$;

-- ---------------------------------------------------------------- seller: set / change
create or replace function public.set_lot_pickup(
  p_lot_id uuid, p_lat numeric, p_lng numeric, p_landmark text, p_slot_date date, p_slot_part text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  l public.lots;
  v_landmark text := nullif(btrim(regexp_replace(coalesce(p_landmark, ''), '\s+', ' ', 'g')), '');
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_area jsonb;
begin
  select * into l from public.lots where id = p_lot_id for update;
  if not found or l.seller_id is distinct from auth.uid() then
    raise exception using errcode = 'DH004', message = 'not_allowed';
  end if;
  if l.status <> 'sold' or l.buyer_id is null
     or exists (select 1 from public.lot_pickups where lot_id = l.id and status = 'collected') then
    raise exception using errcode = 'DH003', message = 'lot_unavailable';
  end if;

  if v_landmark is null or char_length(v_landmark) < 3 or char_length(v_landmark) > 200
     or p_slot_part is null or p_slot_part not in ('morning', 'evening')
     or p_slot_date is null or p_slot_date < v_today or p_slot_date > v_today + 2
     or (p_lat is null) <> (p_lng is null) then
    raise exception using errcode = 'DH005', message = 'invalid_input';
  end if;

  if p_lat is not null then
    select value into v_area from public.app_settings where key = 'report_area';
    if p_lat < (v_area ->> 'lat_min')::numeric or p_lat > (v_area ->> 'lat_max')::numeric
       or p_lng < (v_area ->> 'lng_min')::numeric or p_lng > (v_area ->> 'lng_max')::numeric then
      raise exception using errcode = 'DH009', message = 'outside_area';
    end if;
  end if;

  insert into public.lot_pickups (lot_id, seller_id, buyer_id, lat, lng, landmark, slot_date, slot_part)
  values (l.id, l.seller_id, l.buyer_id, round(p_lat, 6), round(p_lng, 6), v_landmark, p_slot_date, p_slot_part)
  on conflict (lot_id) do update
    set buyer_id = excluded.buyer_id, lat = excluded.lat, lng = excluded.lng, landmark = excluded.landmark,
        slot_date = excluded.slot_date, slot_part = excluded.slot_part, updated_at = now();

  return public._pickup_json(l.id, auth.uid());
end $$;

-- ---------------------------------------------------------------- buyer: collected
-- Marks the lot collected and clears the exact pin and landmark.
create or replace function public.mark_pickup_collected(p_lot_id uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  l public.lots;
begin
  select * into l from public.lots where id = p_lot_id for update;
  if not found or l.status <> 'sold' or l.buyer_id is distinct from auth.uid() then
    raise exception using errcode = 'DH004', message = 'not_allowed';
  end if;
  update public.lot_pickups
  set status = 'collected', collected_at = now(), lat = null, lng = null, landmark = null, updated_at = now()
  where lot_id = l.id and status = 'scheduled';
  if not found then
    raise exception using errcode = 'DH003', message = 'lot_unavailable';
  end if;
  return public._pickup_json(l.id, auth.uid());
end $$;

-- ---------------------------------------------------------------- grants
revoke execute on function
  public._pickup_json(uuid, uuid), public.lot_pickup(uuid), public.my_pickups(),
  public.set_lot_pickup(uuid, numeric, numeric, text, date, text), public.mark_pickup_collected(uuid)
from public, anon, authenticated;

grant execute on function
  public.lot_pickup(uuid), public.my_pickups(),
  public.set_lot_pickup(uuid, numeric, numeric, text, date, text), public.mark_pickup_collected(uuid)
to authenticated;

grant execute on all functions in schema public to service_role;

-- ---------------------------------------------------------------- demo reset
-- Same as before, plus: pickups on lots this demo account sold or bought are removed.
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

  delete from public.lot_pickups where seller_id = me.id or buyer_id = me.id;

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
