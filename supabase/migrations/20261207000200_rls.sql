-- Row-level security: ON for every table, policies per role.
--
-- Principles
--  * Clients never write to lots / bids / trades directly: those go through
--    SECURITY DEFINER functions (20261207000300_functions.sql) that enforce the
--    business rules (80% floor, battery visibility, hash chain).
--  * Helper functions used inside policies are SECURITY DEFINER so policies
--    never recurse into each other's tables.
--  * City officers get NO raw lot rows (exact GPS + seller). They read trades
--    (read-only) and aggregated, anonymised data through functions.
--  * Every function revokes the default PUBLIC execute grant and grants
--    explicitly. Keep doing this in later migrations.

-- ---------------------------------------------------------------- helpers
create or replace function public.my_role()
returns public.user_role
language sql stable security definer set search_path = public, pg_temp
as $$ select role from public.profiles where id = auth.uid() $$;

create or replace function public.setting_num(p_key text, p_default numeric)
returns numeric
language sql stable security definer set search_path = public, pg_temp
as $$ select coalesce((select (value #>> '{}')::numeric from public.app_settings where key = p_key), p_default) $$;

-- Can the current user (as an approved business) see this listed lot?
-- Waste hierarchy: reuse/repair lots go to refurbishers and repairers first;
-- recyclers see them only after the priority window. Battery lots only reach
-- recyclers marked accepts_batteries.
create or replace function public.business_can_see_lot(
  p_route public.lot_route, p_is_battery boolean, p_listed_at timestamptz)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.businesses b
    where b.profile_id = auth.uid()
      and b.status = 'approved'
      and (not p_is_battery or b.accepts_batteries)
      and case b.kind
            when 'refurbisher' then p_route in ('reuse', 'repair', 'refurbish')
            when 'repairer'    then p_route = 'repair'
            when 'recycler'    then p_route = 'recycle'
                                    or p_listed_at < now() - make_interval(
                                         mins => public.setting_num('priority_window_minutes', 60)::int)
          end
  )
$$;

create or replace function public.is_seller_of(p_lot_id uuid)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select exists (select 1 from public.lots where id = p_lot_id and seller_id = auth.uid()) $$;

create or replace function public.is_repairer_of(p_lot_id uuid)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select exists (select 1 from public.repair_jobs where lot_id = p_lot_id and repairer_id = auth.uid()) $$;

-- Can the current user read this lot at all? (used by child tables)
create or replace function public.can_read_lot(p_lot_id uuid)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.lots l
    where l.id = p_lot_id
      and (l.seller_id = auth.uid()
           or l.buyer_id = auth.uid()
           or public.my_role() = 'auditor'
           or (l.status = 'listed' and public.business_can_see_lot(l.route, l.is_battery, l.listed_at))
           or public.is_repairer_of(l.id))
  )
$$;

revoke execute on function public.my_role(), public.setting_num(text, numeric),
  public.business_can_see_lot(public.lot_route, boolean, timestamptz),
  public.is_seller_of(uuid), public.is_repairer_of(uuid), public.can_read_lot(uuid) from public;
grant execute on function public.my_role(), public.setting_num(text, numeric),
  public.business_can_see_lot(public.lot_route, boolean, timestamptz),
  public.is_seller_of(uuid), public.is_repairer_of(uuid), public.can_read_lot(uuid)
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------- enable RLS everywhere
alter table public.wards           enable row level security;
alter table public.categories      enable row level security;
alter table public.device_models   enable row level security;
alter table public.resale_prices   enable row level security;
alter table public.material_rates  enable row level security;
alter table public.composition     enable row level security;
alter table public.impact_factors  enable row level security;
alter table public.app_settings    enable row level security;
alter table public.profiles        enable row level security;
alter table public.businesses      enable row level security;
alter table public.chain_heads     enable row level security;
alter table public.lots            enable row level security;
alter table public.lot_photos      enable row level security;
alter table public.bids            enable row level security;
alter table public.trades          enable row level security;
alter table public.flags           enable row level security;
alter table public.citizen_reports enable row level security;
alter table public.bulk_pickups    enable row level security;
alter table public.repair_jobs     enable row level security;

-- ---------------------------------------------------------------- table grants (explicit, least privilege)
revoke all on all tables in schema public from anon, authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

-- Reference data: readable by everyone (prices and factors are public by design).
grant select on public.wards, public.categories, public.device_models, public.resale_prices,
  public.material_rates, public.composition, public.impact_factors, public.app_settings
  to anon, authenticated;
-- Auditors edit price and impact tables (RLS below restricts to auditors).
grant insert, update, delete on public.categories, public.device_models, public.resale_prices,
  public.material_rates, public.composition, public.impact_factors, public.app_settings
  to authenticated;

grant select on public.profiles, public.businesses, public.lots, public.lot_photos, public.bids,
  public.trades, public.flags, public.citizen_reports, public.bulk_pickups, public.repair_jobs
  to authenticated;
-- Users may edit only these profile columns (never role / is_demo).
grant update (display_name, phone, lang, home_ward_id, home_lat, home_lng) on public.profiles to authenticated;
-- Businesses may edit their name / registration number; status changes go through review_business().
grant update (org_name, cpcb_reg_no) on public.businesses to authenticated;
-- chain_heads: no client access at all.

-- ---------------------------------------------------------------- policies: reference data
do $$
declare t text;
begin
  foreach t in array array['wards', 'categories', 'device_models', 'resale_prices',
                           'material_rates', 'composition', 'impact_factors', 'app_settings']
  loop
    execute format('create policy %I on public.%I for select to anon, authenticated using (true)',
                   t || '_read_all', t);
  end loop;
  foreach t in array array['categories', 'device_models', 'resale_prices',
                           'material_rates', 'composition', 'impact_factors', 'app_settings']
  loop
    execute format('create policy %I on public.%I for insert to authenticated with check (public.my_role() = ''auditor'')',
                   t || '_auditor_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.my_role() = ''auditor'') with check (public.my_role() = ''auditor'')',
                   t || '_auditor_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.my_role() = ''auditor'')',
                   t || '_auditor_delete', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- policies: people
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.my_role() = 'auditor');
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- Approved businesses form a public directory for signed-in users (workers see who is buying).
create policy businesses_read on public.businesses for select to authenticated
  using (status = 'approved' or profile_id = auth.uid() or public.my_role() = 'auditor');
create policy businesses_update_own on public.businesses for update to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());

-- ---------------------------------------------------------------- policies: lots and trading
create policy lots_read on public.lots for select to authenticated
  using (
    seller_id = auth.uid()
    or buyer_id = auth.uid()
    or public.my_role() = 'auditor'
    or (status = 'listed' and public.business_can_see_lot(route, is_battery, listed_at))
    or public.is_repairer_of(id)
  );
-- No insert/update/delete policies: writes only via create_lot(), accept_bid(), etc.

create policy lot_photos_read on public.lot_photos for select to authenticated
  using (public.can_read_lot(lot_id));

create policy bids_read on public.bids for select to authenticated
  using (recycler_id = auth.uid() or public.is_seller_of(lot_id) or public.my_role() = 'auditor');

-- City officers: read-only on trades.
create policy trades_read on public.trades for select to authenticated
  using (seller_id = auth.uid() or buyer_id = auth.uid() or public.my_role() in ('officer', 'auditor'));

-- ---------------------------------------------------------------- policies: auditor, city, public
create policy flags_read on public.flags for select to authenticated
  using (public.my_role() = 'auditor');

-- Citizen reports: inserted only via submit_citizen_report() (rate-limited, milestone 5).
create policy citizen_reports_read on public.citizen_reports for select to authenticated
  using (public.my_role() in ('officer', 'auditor'));

-- Bulk pickups: inserted only via book_bulk_pickup() (milestone 8).
create policy bulk_pickups_read on public.bulk_pickups for select to authenticated
  using (assigned_worker_id = auth.uid() or public.my_role() = 'auditor');

create policy repair_jobs_read on public.repair_jobs for select to authenticated
  using (repairer_id = auth.uid() or public.is_seller_of(lot_id) or public.my_role() = 'auditor');
