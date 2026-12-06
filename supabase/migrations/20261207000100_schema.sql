-- Dhatu schema: tables and types.
-- Row-level security and grants live in 20261207000200_rls.sql.
-- Server-side business rules live in 20261207000300_functions.sql.

-- ---------------------------------------------------------------- types
create type public.user_role as enum ('worker', 'recycler', 'repairer', 'officer', 'auditor');
create type public.business_kind as enum ('recycler', 'refurbisher', 'repairer');
create type public.verification_status as enum ('pending', 'approved', 'rejected');
create type public.lot_status as enum ('listed', 'sold', 'in_repair', 'refurbished', 'cancelled');
-- Waste hierarchy: reuse > repair > refurbish > recycle
create type public.lot_route as enum ('reuse', 'repair', 'refurbish', 'recycle');
create type public.pricing_method as enum ('resale', 'scrap');
create type public.bid_status as enum ('active', 'accepted', 'rejected', 'withdrawn');
create type public.trade_method as enum ('bid', 'fallback', 'repair');
create type public.flag_kind as enum ('duplicate_photo', 'weight_outlier', 'gps_far', 'incomplete_checklist');
create type public.review_status as enum ('open', 'cleared', 'confirmed');
create type public.report_kind as enum ('burning', 'dumping');
create type public.report_status as enum ('open', 'action_taken');
create type public.pickup_status as enum ('requested', 'assigned', 'completed', 'cancelled');
create type public.repair_status as enum ('assigned', 'in_progress', 'refurbished', 'failed');

-- ---------------------------------------------------------------- reference data
-- Ward centre points are APPROXIMATE (hand-placed), not official boundaries.
create table public.wards (
  id          text primary key,
  name        text not null,
  name_hi     text,
  zone        text,
  lat         numeric(9, 6) not null,
  lng         numeric(9, 6) not null
);

create table public.categories (
  slug            text primary key,
  name            text not null,
  name_hi         text,
  is_hazardous    boolean not null default false,
  is_battery      boolean not null default false,  -- battery stream: only battery-accepting recyclers
  has_screen      boolean not null default false,
  has_battery     boolean not null default false,  -- device contains a battery
  reusable        boolean not null default true,
  repairable      boolean not null default false,
  typical_kg_min  numeric(10, 3) not null,
  typical_kg_max  numeric(10, 3) not null
);

-- Model-code lookup used by OCR (e.g. SM-S938 -> Galaxy S25 Ultra).
-- match_kind 'code' = printed model number on label; 'name' = marketing name (Settings screen).
create table public.device_models (
  id            serial primary key,
  code_pattern  text not null unique,
  match_kind    text not null default 'code' check (match_kind in ('code', 'name')),
  brand         text not null,
  name          text not null,
  category      text not null references public.categories (slug),
  release_year  int
);

-- Buyback (resale) table. SAMPLE DATA. One row per model, or a category fallback row.
create table public.resale_prices (
  id              serial primary key,
  model_id        int references public.device_models (id) on delete cascade,
  category        text references public.categories (slug),
  price_good_inr  numeric(12, 2) not null check (price_good_inr >= 0),
  data_label      text not null default 'SAMPLE DATA',
  updated_at      date not null,
  check ((model_id is null) <> (category is null))
);
create unique index resale_prices_model_uq on public.resale_prices (model_id) where model_id is not null;
create unique index resale_prices_category_uq on public.resale_prices (category) where category is not null;

-- Sample metal / material rates for scrap value. SAMPLE DATA.
create table public.material_rates (
  material     text primary key,
  name         text not null,
  inr_per_kg   numeric(12, 2) not null check (inr_per_kg >= 0),
  data_label   text not null default 'SAMPLE DATA',
  updated_at   date not null
);

-- Material composition per category (kg of material per kg of device). ESTIMATE.
create table public.composition (
  category    text not null references public.categories (slug) on delete cascade,
  material    text not null references public.material_rates (material),
  kg_per_kg   numeric(6, 4) not null check (kg_per_kg >= 0 and kg_per_kg <= 1),
  source      text not null default 'TODO',
  primary key (category, material)
);

-- CO2e avoided per kg of material recovered vs virgin production. ESTIMATE.
create table public.impact_factors (
  material         text primary key references public.material_rates (material),
  co2e_kg_per_kg   numeric(8, 3) not null,
  source           text not null default 'TODO',
  data_label       text not null default 'ESTIMATE',
  updated_at       date not null
);

create table public.app_settings (
  key          text primary key,
  value        jsonb not null,
  description  text
);

-- ---------------------------------------------------------------- people
create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  role          public.user_role not null default 'worker',
  display_name  text,
  phone         text,
  lang          text not null default 'hi',
  home_ward_id  text references public.wards (id),
  home_lat      numeric(9, 6),
  home_lng      numeric(9, 6),
  is_demo       boolean not null default false,
  created_at    timestamptz not null default now()
);

-- Registered recyclers, refurbishers and repairers. Only 'approved' ones can bid / take jobs.
create table public.businesses (
  profile_id         uuid primary key references public.profiles (id) on delete cascade,
  kind               public.business_kind not null,
  org_name           text not null,
  cpcb_reg_no        text,
  status             public.verification_status not null default 'pending',
  accepts_batteries  boolean not null default false,
  is_fallback        boolean not null default false,  -- buys unsold lots at the floor price
  reviewed_by        uuid references public.profiles (id),
  reviewed_at        timestamptz,
  created_at         timestamptz not null default now(),
  is_seed            boolean not null default false,
  seed_snapshot      jsonb
);

-- ---------------------------------------------------------------- lots + tamper-evident record
-- Per-seller hash chain head (internal; no client access).
create table public.chain_heads (
  seller_id  uuid primary key references public.profiles (id) on delete cascade,
  last_seq   bigint not null default 0,
  last_hash  text not null
);

create table public.lots (
  id                  uuid primary key default gen_random_uuid(),
  seller_id           uuid not null references public.profiles (id) on delete cascade,
  category            text not null references public.categories (slug),
  model_id            int references public.device_models (id),
  model_text          text,
  is_working          boolean not null,
  is_repairable       boolean not null default false,
  condition           text check (condition in ('good', 'fair', 'poor')),
  weight_kg           numeric(10, 3) not null check (weight_kg > 0),
  quantity            int not null default 1 check (quantity > 0),
  fair_estimate_inr   numeric(12, 2) not null check (fair_estimate_inr >= 0),
  pricing_method      public.pricing_method not null,
  route               public.lot_route not null,
  is_hazardous        boolean not null default false,
  is_battery          boolean not null default false,
  checklist           jsonb not null default '{}'::jsonb,
  checklist_complete  boolean not null default false,
  lat                 numeric(9, 6),
  lng                 numeric(9, 6),
  ward_id             text references public.wards (id),
  status              public.lot_status not null default 'listed',
  listed_at           timestamptz not null default now(),
  sold_at             timestamptz,
  buyer_id            uuid references public.profiles (id),
  final_price_inr     numeric(12, 2),
  impact              jsonb,                      -- snapshot of impact estimate (milestone 4)
  cable_unburnt_kg    numeric(10, 3) not null default 0,
  bulk_pickup_id      uuid,
  photo_sha256        text[] not null default '{}',  -- sorted; part of the record hash
  chain_seq           bigint,
  prev_hash           text,
  record_hash         text unique,
  created_at          timestamptz not null default date_trunc('milliseconds', now()),
  is_seed             boolean not null default false,
  seed_snapshot       jsonb,
  unique (seller_id, chain_seq)
);
create index lots_status_idx on public.lots (status, listed_at);
create index lots_seller_idx on public.lots (seller_id, chain_seq);
create index lots_ward_idx on public.lots (ward_id);

create table public.lot_photos (
  id            uuid primary key default gen_random_uuid(),
  lot_id        uuid not null references public.lots (id) on delete cascade,
  storage_path  text not null,
  sha256        text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  phash         text check (phash ~ '^[0-9a-f]{16}$'),   -- 64-bit perceptual hash (dHash), hex
  kind          text not null default 'main' check (kind in ('main', 'label', 'before', 'after')),
  created_at    timestamptz not null default now()
);
create index lot_photos_lot_idx on public.lot_photos (lot_id);

create table public.bids (
  id            uuid primary key default gen_random_uuid(),
  lot_id        uuid not null references public.lots (id) on delete cascade,
  recycler_id   uuid not null references public.profiles (id) on delete cascade,
  amount_inr    numeric(12, 2) not null check (amount_inr > 0),
  status        public.bid_status not null default 'active',
  created_at    timestamptz not null default now(),
  is_seed       boolean not null default false,
  seed_snapshot jsonb
);
create index bids_lot_idx on public.bids (lot_id);
create unique index bids_one_active_per_buyer on public.bids (lot_id, recycler_id) where status = 'active';

create table public.trades (
  id          uuid primary key default gen_random_uuid(),
  lot_id      uuid not null unique references public.lots (id) on delete cascade,
  seller_id   uuid not null references public.profiles (id),
  buyer_id    uuid not null references public.profiles (id),
  price_inr   numeric(12, 2) not null,
  method      public.trade_method not null,
  receipt_no  text not null unique,
  created_at  timestamptz not null default now(),
  is_seed     boolean not null default false
);

-- ---------------------------------------------------------------- auditor, city, public
create table public.flags (
  id            uuid primary key default gen_random_uuid(),
  lot_id        uuid not null references public.lots (id) on delete cascade,
  kind          public.flag_kind not null,
  details       jsonb not null default '{}'::jsonb,
  status        public.review_status not null default 'open',
  reviewed_by   uuid references public.profiles (id),
  reviewed_at   timestamptz,
  created_at    timestamptz not null default now(),
  is_seed       boolean not null default false,
  seed_snapshot jsonb,
  unique (lot_id, kind)
);

create table public.citizen_reports (
  id            uuid primary key default gen_random_uuid(),
  kind          public.report_kind not null,
  lat           numeric(9, 6) not null,
  lng           numeric(9, 6) not null,
  ward_id       text references public.wards (id),
  photo_path    text,
  note          text check (char_length(note) <= 500),
  status        public.report_status not null default 'open',
  action_note   text check (char_length(action_note) <= 500),
  acted_by      uuid references public.profiles (id),
  acted_at      timestamptz,
  ip_hash       text,
  created_at    timestamptz not null default now(),
  is_seed       boolean not null default false,
  seed_snapshot jsonb
);

create table public.bulk_pickups (
  id                  uuid primary key default gen_random_uuid(),
  org_name            text not null check (char_length(org_name) <= 200),
  org_type            text not null check (org_type in ('office', 'school', 'rwa', 'other')),
  contact_name        text not null,
  contact_phone       text not null,
  address             text not null,
  lat                 numeric(9, 6),
  lng                 numeric(9, 6),
  ward_id             text references public.wards (id),
  est_items           int check (est_items > 0),
  preferred_date      date,
  status              public.pickup_status not null default 'requested',
  assigned_worker_id  uuid references public.profiles (id),
  certificate_no      text unique,
  created_at          timestamptz not null default now(),
  is_seed             boolean not null default false,
  seed_snapshot       jsonb
);
alter table public.lots
  add constraint lots_bulk_pickup_fk foreign key (bulk_pickup_id) references public.bulk_pickups (id) on delete set null;

create table public.repair_jobs (
  id                 uuid primary key default gen_random_uuid(),
  lot_id             uuid not null unique references public.lots (id) on delete cascade,
  repairer_id        uuid not null references public.profiles (id),
  gear_checklist     jsonb not null default '{}'::jsonb,
  before_photo_path  text,
  after_photo_path   text,
  status             public.repair_status not null default 'assigned',
  completed_at       timestamptz,
  created_at         timestamptz not null default now(),
  is_seed            boolean not null default false,
  seed_snapshot      jsonb
);
