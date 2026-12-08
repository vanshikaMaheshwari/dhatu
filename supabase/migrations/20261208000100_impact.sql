-- Milestone 4: sustainability.
--   * unburnt-cable bonus in the fair estimate (SAMPLE DATA)
--   * lot_impact(): impact ESTIMATE per lot, stored on every lot as a snapshot
--   * worker_impact(): a worker's own totals for the impact screen
-- Impact figures are ESTIMATES from placeholder factors (sources TODO).
-- They are NOT carbon credits. Mirrored in src/shared/impact.ts.

-- ---------------------------------------------------------------- settings
-- Also part of seed_reference() for fresh databases (generated from
-- src/config/pricing-sample.json); inserted here for databases that already exist.
insert into public.app_settings (key, value, description) values
  ('unburnt_cable_bonus_inr_per_kg', '15'::jsonb,
   'SAMPLE ASSUMPTION: extra INR per kg added to the fair estimate for cable sold whole (unburnt), so selling intact pays better than burning it for copper. Part of the price the buyer pays.')
on conflict (key) do nothing;

-- ---------------------------------------------------------------- pricing
-- As before, plus: cable sold whole earns weight x unburnt_cable_bonus_inr_per_kg.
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
  v_bonus  numeric := 0;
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

  if p_category = 'cable' then
    v_bonus := coalesce(p_weight_kg, 0) * public.setting_num('unburnt_cable_bonus_inr_per_kg', 0);
  end if;

  return query select round(coalesce(v_per_kg, 0) * coalesce(p_weight_kg, 0)
                            * public.setting_num('scrap_value_share', 0.7) + v_bonus),
                      'scrap'::public.pricing_method;
end $$;

-- ---------------------------------------------------------------- impact per lot
-- materials (kg) = weight x composition share. CO2e avoided: recycle basis =
-- sum(material kg x factor); reuse basis (reuse/repair/refurbish route and the
-- category has a reuse factor) = avoided manufacture per device x quantity.
create or replace function public.lot_impact(
  p_category text, p_route public.lot_route, p_weight_kg numeric, p_quantity int)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v_reuse numeric;
  v_basis text;
  v_mats  jsonb;
  v_total numeric;
  v_co2   numeric;
  v_batt  numeric;
begin
  select (s.value ->> p_category)::numeric into v_reuse
  from public.app_settings s where s.key = 'reuse_avoided_manufacture_co2e_kg';
  v_basis := case when p_route in ('reuse', 'repair', 'refurbish') and v_reuse is not null
                  then 'reuse' else 'recycle' end;

  select coalesce(jsonb_object_agg(c.material, round(c.kg_per_kg * p_weight_kg, 3)), '{}'::jsonb),
         coalesce(round(sum(c.kg_per_kg) * p_weight_kg, 3), 0),
         coalesce(sum(c.kg_per_kg * p_weight_kg * coalesce(f.co2e_kg_per_kg, 0)), 0),
         coalesce(round(sum(c.kg_per_kg) filter (where c.material = 'battery_li') * p_weight_kg, 3), 0)
    into v_mats, v_total, v_co2, v_batt
  from public.composition c
  left join public.impact_factors f on f.material = c.material
  where c.category = p_category and c.kg_per_kg > 0;

  if v_basis = 'reuse' then
    v_co2 := v_reuse * greatest(coalesce(p_quantity, 1), 1);
  end if;

  return jsonb_build_object(
    'label', 'ESTIMATE',
    'basis', v_basis,
    'materials', v_mats,
    'materials_kg', v_total,
    'co2e_kg', round(v_co2, 2),
    'cable_unburnt_kg', case when p_category = 'cable' then round(p_weight_kg, 3) else 0 end,
    'battery_kg', v_batt);
end $$;

-- Every new lot gets its impact snapshot, whoever inserts it (create_lot,
-- seed_world). The snapshot is not part of the record hash.
create or replace function public._lots_fill_impact()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if new.impact is null then
    new.impact := public.lot_impact(new.category, new.route, new.weight_kg, new.quantity);
  end if;
  return new;
end $$;

drop trigger if exists lots_fill_impact on public.lots;
create trigger lots_fill_impact before insert on public.lots
  for each row execute function public._lots_fill_impact();

update public.lots set impact = public.lot_impact(category, route, weight_kg, quantity)
where impact is null;

-- ---------------------------------------------------------------- worker totals
-- The caller's own totals. Only lots sold to a registered buyer (or
-- refurbished) count. Numbers are ESTIMATES except lots and earnings.
create or replace function public.worker_impact()
returns jsonb
language sql stable security definer set search_path = public, pg_temp
as $$
  with mine as (
    select l.*, l.status in ('sold', 'refurbished') as done
    from public.lots l
    where l.seller_id = auth.uid()
  ),
  mats as (
    select m.key as material, round(sum(m.value::numeric), 3) as kg
    from mine, jsonb_each_text(coalesce(mine.impact -> 'materials', '{}'::jsonb)) m
    where mine.done
    group by m.key
  )
  select jsonb_build_object(
    'label', 'ESTIMATE',
    'lots_sold', count(*) filter (where done),
    'lots_listed', count(*) filter (where status = 'listed'),
    'earnings_inr', coalesce(sum(final_price_inr) filter (where done), 0),
    'materials_kg', coalesce(round(sum((impact ->> 'materials_kg')::numeric) filter (where done), 3), 0),
    'co2e_kg', coalesce(round(sum((impact ->> 'co2e_kg')::numeric) filter (where done), 2), 0),
    'cable_unburnt_kg', coalesce(round(sum((impact ->> 'cable_unburnt_kg')::numeric) filter (where done), 3), 0),
    'battery_kg', coalesce(round(sum((impact ->> 'battery_kg')::numeric) filter (where done), 3), 0),
    'battery_lots_safe', count(*) filter (where done and is_battery and checklist_complete),
    'reuse_lots', count(*) filter (where done and impact ->> 'basis' = 'reuse'),
    'devices_reused', coalesce(sum(quantity) filter (where done and impact ->> 'basis' = 'reuse'), 0),
    'full_checklist_lots', count(*) filter (where done and checklist_complete),
    'materials', coalesce((select jsonb_object_agg(material, kg) from mats), '{}'::jsonb))
  from mine
$$;

-- ---------------------------------------------------------------- grants
revoke execute on function
  public.lot_impact(text, public.lot_route, numeric, int),
  public._lots_fill_impact(),
  public.worker_impact()
from public, anon, authenticated;

grant execute on function public.lot_impact(text, public.lot_route, numeric, int) to anon, authenticated;
grant execute on function public.worker_impact() to authenticated;
grant execute on all functions in schema public to service_role;
