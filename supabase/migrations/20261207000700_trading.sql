-- Milestone 3: trading. Bids (with the server-side 80% floor), accepting an
-- offer, the fallback buyer, receipt data and the EPR purchase export.
--
-- Clients never write bids / trades / lot sale columns directly (no RLS write
-- policies exist). Everything goes through these SECURITY DEFINER functions.
-- Error codes follow the contract in 20261207000300_functions.sql.
--
-- Sale state (status, buyer, price) is NOT part of a lot's tamper-evident
-- record hash, so selling a lot never breaks the seller's chain.

-- ---------------------------------------------------------------- helpers
-- Minimum acceptable bid, in whole rupees (mirrors src/shared/pricing.ts minimumBid).
create or replace function public.min_bid_for(p_fair numeric)
returns numeric
language sql stable security definer set search_path = public, pg_temp
as $$ select greatest(ceil(round(p_fair * public.setting_num('min_bid_ratio', 0.8), 6)), 1) $$;

create or replace function public._receipt_no(p_lot_id uuid, p_at timestamptz)
returns text
language sql immutable set search_path = public, pg_temp
as $$ select 'DH-' || to_char(p_at at time zone 'Asia/Kolkata', 'YYMMDD') || '-' || upper(substr(p_lot_id::text, 1, 6)) $$;

-- The fallback buyer for a lot (approved, flagged is_fallback, battery-capable if needed).
create or replace function public._fallback_buyer(p_is_battery boolean)
returns uuid
language sql stable security definer set search_path = public, pg_temp
as $$
  select b.profile_id from public.businesses b
  where b.is_fallback and b.status = 'approved' and (not p_is_battery or b.accepts_batteries)
  order by b.org_name, b.profile_id
  limit 1
$$;

-- Records the sale of a locked, listed lot. Internal only.
create or replace function public._record_sale(
  l public.lots, p_buyer uuid, p_price numeric, p_method public.trade_method)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_now timestamptz := date_trunc('milliseconds', now());
  v_receipt text := public._receipt_no(l.id, v_now);
begin
  update public.lots
  set status = 'sold', buyer_id = p_buyer, final_price_inr = p_price, sold_at = v_now
  where id = l.id;
  insert into public.trades (lot_id, seller_id, buyer_id, price_inr, method, receipt_no, created_at)
  values (l.id, l.seller_id, p_buyer, p_price, p_method, v_receipt, v_now);
  return jsonb_build_object('lot_id', l.id, 'receipt_no', v_receipt, 'price_inr', p_price,
                            'method', p_method, 'sold_at', v_now);
end $$;

-- ---------------------------------------------------------------- recycler: bid
-- Places (or raises/lowers) the caller's single active bid on a lot.
create or replace function public.place_bid(p_lot_id uuid, p_amount numeric)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_biz public.businesses;
  l public.lots;
  v_min numeric;
  v_amount numeric;
  v_id uuid;
begin
  if v_uid is null then
    raise exception using errcode = 'DH004', message = 'not_allowed';
  end if;
  select * into v_biz from public.businesses where profile_id = v_uid;
  if not found or v_biz.kind not in ('recycler', 'refurbisher') then
    raise exception using errcode = 'DH004', message = 'not_allowed';
  end if;
  if v_biz.status <> 'approved' then
    raise exception using errcode = 'DH002', message = 'not_approved_business';
  end if;

  select * into l from public.lots where id = p_lot_id for update;
  -- Same visibility rule as RLS: battery lots only for battery-accepting buyers,
  -- reuse/repair lots for refurbishers first.
  if not found or l.status <> 'listed'
     or not public.business_can_see_lot(l.route, l.is_battery, l.listed_at) then
    raise exception using errcode = 'DH003', message = 'lot_unavailable';
  end if;
  if l.seller_id = v_uid then
    raise exception using errcode = 'DH008', message = 'own_lot';
  end if;

  begin
    v_amount := round(p_amount, 2);
  exception when others then
    raise exception using errcode = 'DH005', message = 'invalid_input';
  end;
  v_min := public.min_bid_for(l.fair_estimate_inr);
  if v_amount is null or v_amount > 100000000 then
    raise exception using errcode = 'DH005', message = 'invalid_input';
  end if;
  if v_amount < v_min then
    raise exception using errcode = 'DH001', message = 'bid_below_floor',
      detail = 'minimum ' || v_min::text;
  end if;

  -- Seeded bids are never edited in place (demo reset restores their status only):
  -- retire a seeded bid and place a fresh one instead.
  update public.bids set status = 'withdrawn'
  where lot_id = l.id and recycler_id = v_uid and status = 'active' and is_seed;
  update public.bids set amount_inr = v_amount, created_at = now()
  where lot_id = l.id and recycler_id = v_uid and status = 'active'
  returning id into v_id;
  if v_id is null then
    insert into public.bids (lot_id, recycler_id, amount_inr)
    values (l.id, v_uid, v_amount)
    returning id into v_id;
  end if;

  return jsonb_build_object('id', v_id, 'lot_id', l.id, 'amount_inr', v_amount, 'min_bid_inr', v_min);
end $$;

create or replace function public.withdraw_bid(p_lot_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  update public.bids b set status = 'withdrawn'
  from public.lots l
  where b.lot_id = p_lot_id and b.recycler_id = auth.uid() and b.status = 'active'
    and l.id = b.lot_id and l.status = 'listed';
  if not found then
    raise exception using errcode = 'DH003', message = 'lot_unavailable';
  end if;
end $$;

-- ---------------------------------------------------------------- worker: offers on my lot
-- Active offers (best first) with the buyer's public directory details, plus
-- the fallback offer when no bid has arrived within fallback_after_minutes.
create or replace function public.lot_offers(p_lot_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  l public.lots;
  v_after int := public.setting_num('fallback_after_minutes', 30)::int;
  v_bids jsonb;
  v_fb uuid;
  v_fallback jsonb := null;
  v_fallback_at timestamptz;
begin
  select * into l from public.lots where id = p_lot_id;
  if not found or l.seller_id is distinct from auth.uid() then
    raise exception using errcode = 'DH004', message = 'not_allowed';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', b.id, 'amount_inr', b.amount_inr, 'created_at', b.created_at,
           'org_name', z.org_name, 'cpcb_reg_no', z.cpcb_reg_no, 'kind', z.kind)
         order by b.amount_inr desc, b.created_at), '[]'::jsonb)
  into v_bids
  from public.bids b join public.businesses z on z.profile_id = b.recycler_id
  where b.lot_id = l.id and b.status = 'active' and z.status = 'approved';

  v_fallback_at := l.listed_at + make_interval(mins => v_after);
  if l.status = 'listed' and jsonb_array_length(v_bids) = 0 then
    v_fb := public._fallback_buyer(l.is_battery);
    if v_fb is not null then
      select jsonb_build_object(
               'org_name', z.org_name, 'cpcb_reg_no', z.cpcb_reg_no,
               'price_inr', public.min_bid_for(l.fair_estimate_inr),
               'available', now() >= v_fallback_at)
      into v_fallback
      from public.businesses z where z.profile_id = v_fb;
    end if;
  end if;

  return jsonb_build_object(
    'status', l.status,
    'fair_estimate_inr', l.fair_estimate_inr,
    'min_bid_inr', public.min_bid_for(l.fair_estimate_inr),
    'fallback_after_minutes', v_after,
    'fallback_at', v_fallback_at,
    'bids', v_bids,
    'fallback', v_fallback);
end $$;

-- ---------------------------------------------------------------- worker: accept
create or replace function public.accept_bid(p_bid_id uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  b public.bids;
  l public.lots;
  v_sale jsonb;
begin
  select * into b from public.bids where id = p_bid_id;
  if not found then
    raise exception using errcode = 'DH003', message = 'lot_unavailable';
  end if;
  select * into l from public.lots where id = b.lot_id for update;
  if l.seller_id is distinct from auth.uid() then
    raise exception using errcode = 'DH004', message = 'not_allowed';
  end if;
  -- Re-read the bid after locking the lot, so a concurrent change is seen.
  select * into b from public.bids where id = p_bid_id;
  if l.status <> 'listed' or b.status <> 'active'
     or not exists (select 1 from public.businesses z where z.profile_id = b.recycler_id and z.status = 'approved')
     or b.amount_inr < public.min_bid_for(l.fair_estimate_inr) then
    raise exception using errcode = 'DH003', message = 'lot_unavailable';
  end if;

  update public.bids
  set status = case when id = b.id then 'accepted'::public.bid_status else 'rejected'::public.bid_status end
  where lot_id = l.id and status = 'active';
  v_sale := public._record_sale(l, b.recycler_id, b.amount_inr, 'bid');
  return v_sale;
end $$;

create or replace function public.accept_fallback(p_lot_id uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  l public.lots;
  v_fb uuid;
begin
  select * into l from public.lots where id = p_lot_id for update;
  if not found or l.seller_id is distinct from auth.uid() then
    raise exception using errcode = 'DH004', message = 'not_allowed';
  end if;
  v_fb := public._fallback_buyer(l.is_battery);
  if l.status <> 'listed' or v_fb is null
     or exists (select 1 from public.bids where lot_id = l.id and status = 'active')
     or now() < l.listed_at + make_interval(mins => public.setting_num('fallback_after_minutes', 30)::int) then
    raise exception using errcode = 'DH003', message = 'lot_unavailable';
  end if;
  return public._record_sale(l, v_fb, public.min_bid_for(l.fair_estimate_inr), 'fallback');
end $$;

-- ---------------------------------------------------------------- receipts
-- Everything a PDF receipt needs, for the seller or the buyer of a sold lot.
-- The seller is shown by display name and a short pseudonymous ID only.
create or replace function public.trade_receipt(p_lot_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v jsonb;
begin
  select jsonb_build_object(
           'receipt_no', t.receipt_no, 'sold_at', t.created_at, 'method', t.method,
           'price_inr', t.price_inr, 'fair_estimate_inr', l.fair_estimate_inr,
           'lot_id', l.id, 'category', l.category, 'category_name', c.name,
           'model_text', l.model_text, 'weight_kg', l.weight_kg, 'quantity', l.quantity,
           'is_hazardous', l.is_hazardous, 'route', l.route,
           'ward_name', w.name, 'record_hash', l.record_hash, 'chain_seq', l.chain_seq,
           'cable_unburnt_kg', l.cable_unburnt_kg, 'impact', l.impact,
           'seller_name', sp.display_name, 'seller_ref', upper(substr(l.seller_id::text, 1, 8)),
           'buyer_name', z.org_name, 'buyer_reg_no', z.cpcb_reg_no, 'buyer_kind', z.kind)
  into v
  from public.trades t
  join public.lots l on l.id = t.lot_id
  join public.categories c on c.slug = l.category
  join public.profiles sp on sp.id = l.seller_id
  left join public.businesses z on z.profile_id = t.buyer_id
  left join public.wards w on w.id = l.ward_id
  where t.lot_id = p_lot_id and (t.seller_id = auth.uid() or t.buyer_id = auth.uid());
  if v is null then
    raise exception using errcode = 'DH004', message = 'not_allowed';
  end if;
  return v;
end $$;

-- ---------------------------------------------------------------- EPR export
-- The caller's purchased lots, for CPCB/EPR procurement reporting.
-- Seller ID is the seller's account UUID (pseudonymous, no name or phone).
create or replace function public.epr_purchases(p_from date default null, p_to date default null)
returns table (
  purchase_date date, receipt_no text, lot_id uuid, category text, quantity int, weight_kg numeric,
  price_inr numeric, method public.trade_method, is_hazardous boolean, lot_hash text,
  seller_id uuid, ward text, lat numeric, lng numeric)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from public.businesses where profile_id = auth.uid()) then
    raise exception using errcode = 'DH004', message = 'not_allowed';
  end if;
  return query
    select (t.created_at at time zone 'Asia/Kolkata')::date, t.receipt_no, l.id, l.category, l.quantity,
           l.weight_kg, t.price_inr, t.method, l.is_hazardous, l.record_hash, l.seller_id,
           w.name, l.lat, l.lng
    from public.trades t
    join public.lots l on l.id = t.lot_id
    left join public.wards w on w.id = l.ward_id
    where t.buyer_id = auth.uid()
      and (p_from is null or (t.created_at at time zone 'Asia/Kolkata')::date >= p_from)
      and (p_to is null or (t.created_at at time zone 'Asia/Kolkata')::date <= p_to)
    order by t.created_at desc;
end $$;

-- ---------------------------------------------------------------- grants
revoke execute on function
  public.min_bid_for(numeric), public._receipt_no(uuid, timestamptz), public._fallback_buyer(boolean),
  public._record_sale(public.lots, uuid, numeric, public.trade_method),
  public.place_bid(uuid, numeric), public.withdraw_bid(uuid), public.lot_offers(uuid),
  public.accept_bid(uuid), public.accept_fallback(uuid), public.trade_receipt(uuid),
  public.epr_purchases(date, date)
from public, anon, authenticated;

grant execute on function public.min_bid_for(numeric) to anon, authenticated;
grant execute on function
  public.place_bid(uuid, numeric), public.withdraw_bid(uuid), public.lot_offers(uuid),
  public.accept_bid(uuid), public.accept_fallback(uuid), public.trade_receipt(uuid),
  public.epr_purchases(date, date)
to authenticated;
grant execute on function
  public.min_bid_for(numeric), public._receipt_no(uuid, timestamptz), public._fallback_buyer(boolean),
  public._record_sale(public.lots, uuid, numeric, public.trade_method),
  public.place_bid(uuid, numeric), public.withdraw_bid(uuid), public.lot_offers(uuid),
  public.accept_bid(uuid), public.accept_fallback(uuid), public.trade_receipt(uuid),
  public.epr_purchases(date, date)
to service_role;
