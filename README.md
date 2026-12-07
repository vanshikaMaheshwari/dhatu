# Dhatu (धातु)

**Fair prices and safe handling for India's e-waste workers. A bridge from the informal to the formal sector, and data infrastructure for the city.**

HackRush 2026, Smart Cities & Sustainability track.

## The problem

Most of India's e-waste is collected by informal workers: kabadiwalas and small dismantlers, for example in Seelampur, Delhi. They:

- sell blind, far below fair value;
- face cuts, lead and toxic dust, lithium-battery fires and smoke from burning cables;
- have no records, so registered recyclers can't buy from them traceably and the workers stay invisible.

Cities have almost no data on where their e-waste goes.

## The solution

Under the **E-Waste (Management) Rules, 2022**, producers meet EPR targets by buying EPR certificates only from **registered** recyclers, and recyclers must report the quantities they procure on the CPCB portal. Dhatu connects informal collectors to that formal chain:

- **Workers** photograph a device and get a fair price. A working device is priced from a buyback table; a dead one from its material value. They follow a short **safe-handling and pre-sorting** checklist (keep devices whole, never burn cables, never break screens or CRTs, store batteries safely). Then they sell to verified recyclers, refurbishers or repairers. Dhatu gives **no dismantling instructions**.
- **Every lot gets a tamper-evident record** (a SHA-256 hash chain) that a recycler can use as sourcing evidence.
- **Waste hierarchy:** reuse > repair > refurbish > recycle. Working or repairable devices are offered to refurbishers and repairers first.
- **Cities** get ward-level, anonymised data: volumes, outcomes, citizen reports of burning or dumping, and suggested collection kiosks.
- All impact numbers are **estimates with a visible method**. Dhatu does not claim carbon credits.

## Architecture

```mermaid
flowchart LR
  subgraph Phone["Browser / PWA (Vite + React + TS)"]
    UI[Role screens<br/>EN + HI]
    TS[shared/: pricing, canonical JSON,<br/>hash chain, safety checklist]
    OCR[Tesseract.js OCR<br/>identifyDevice]
  end
  subgraph Supabase
    AUTH[Auth]
    PG[(Postgres<br/>RLS on every table)]
    FN[SECURITY DEFINER functions<br/>create_lot, estimate_price,<br/>review_business, reset_demo_data]
    ST[Storage<br/>private buckets]
  end
  API[Vercel function<br/>GET /api/city/summary]
  CITY[City command centre]

  UI --> AUTH
  UI -- "select (RLS)" --> PG
  UI -- "rpc" --> FN --> PG
  UI --> ST
  TS -. "same rules, mirrored + tested" .- FN
  API --> PG
  CITY --> API
```

- The **server is the authority.** Lots are created only through `create_lot()`, which recomputes the fair estimate (so the 80% bid floor can't be gamed), the route, hazard tags, checklist completeness and the record hash. Clients have no insert or update rights on lots, bids or trades.
- **The client mirrors the rules** in `src/shared/` for instant, offline previews and independent chain verification. `tests/db/parity.test.ts` proves SQL and TypeScript agree.
- **Tamper-evident record:** `record_hash = SHA-256(prev_hash + canonical_json(lot) + photo_sha256s)`, with one chain per seller starting from 64 zeros. Anyone holding the records can recompute it; any edit to a past lot breaks it.
- **Errors:** database functions raise codes `DH001` to `DH008`. The client maps them to short translated messages (`src/lib/errors.ts`) and never shows raw database text.

## Folder structure

```
src/
  config/      JSON seed data: categories, SAMPLE prices, ESTIMATE impact factors, wards, settings, demo accounts
  shared/      pure logic shared with tests: pricing, canonical JSON, hash chain, safety checklist
  lib/         supabase client, auth context, error mapping, formatting
  components/  Screen (header, read-aloud, language), Bi (bilingual label), tiles, states
  features/    one folder per role: worker, recycler, repairer, city, auditor, auth, public
  styles/      "bazaar signboard" design tokens + base styles
  i18n/        en.json, hi.json
supabase/migrations/   schema, RLS, functions, generated reference data, seed_world, storage
scripts/       seed.ts (demo accounts + Delhi world), gen-seed-sql.ts, people.ts
tests/         unit/ (pricing, hash chain) and db/ (RLS, SQL<->TS parity, demo reset) on PGlite
```

## Setup (local)

Requirements: **Node 22 LTS** (see `.nvmrc`) and a free [Supabase](https://supabase.com) project. Docker is **not** needed.

1. **Install.**
   ```
   npm install
   ```
2. **Create a Supabase project.** Then in *Project Settings → API* copy the project URL, the `anon` key and the `service_role` key.
3. **Configure.** Copy `.env.example` to `.env` and fill in the values. Never commit `.env`. The service-role key is used only by `npm run seed`, never by the browser.
4. **Turn off email confirmation for the demo** (optional, lets new sign-ups log in straight away): *Authentication → Sign In / Providers → Email → Confirm email: off*.
5. **Push the database.** This applies schema, RLS, functions, reference data and storage buckets.
   ```
   npx supabase login
   npx supabase link --project-ref YOUR-PROJECT-REF   # the Project ID in Project Settings → General
   npm run db:push
   ```
6. **Seed the demo world.** This creates the demo accounts and Delhi data. It **wipes lots, bids, trades, reports and pickups**, so only run it on a demo project.
   ```
   npm run seed
   ```
7. **Run.**
   ```
   npm run dev
   ```
   Open http://localhost:5173.

### Tests

```
npm test
```

The database tests run our real migrations inside **PGlite** (Postgres compiled to WebAssembly, in-process), with a small stand-in for Supabase's `auth` schema and roles. They then query as `anon` / `authenticated` users exactly as the Supabase API does. No Docker and no cloud project are needed.

| Suite | What it proves |
|---|---|
| `tests/unit/pricing.test.ts` | buyback vs scrap pricing, condition factors, route hierarchy, 80% floor maths |
| `tests/unit/hashchain.test.ts` | canonical JSON format; chain detects edits, swapped photos, deletions, re-linking |
| `tests/db/parity.test.ts` | SQL and TS agree on 300+ pricing cases, routes, checklists and record hashes; seeded chains verify; reference migration is up to date |
| `tests/db/rls.test.ts` | per-role access: anon, worker, recyclers (battery / no battery / pending), refurbisher, officer, auditor; no privilege escalation at signup |
| `tests/db/demo-reset.test.ts` | demo data resets on login without breaking the hash chain |
| `tests/db/create-lot.test.ts` | the sell flow's `create_lot()`: server-computed price and route, ward from GPS, battery/cable tagging, input validation |
| `tests/db/trading.test.ts` | 80% floor enforced server-side (and tunable), only approved buyers bid, battery visibility, refurbishers first, accept/withdraw, fallback buyer timing, receipts private to buyer and seller, EPR export, demo reset after trading |
| `tests/unit/device-id.test.ts` | OCR text to model matching, look-alike characters, `identifyDevice()` interface |
| `tests/unit/csv.test.ts` | EPR CSV columns, RFC 4180 quoting, spreadsheet formula-injection guard |
| `tests/unit/receipt.test.ts` | receipt content, IST time, hazardous / unburnt-cable lines, safe fallback for text the PDF font cannot draw |
| `tests/unit/i18n.test.ts` | English and Hindi have the same keys; every key used in code exists; worker copy is really Hindi |

### Changing reference data (prices, factors, models)

Edit the JSON in `src/config/`, then run `npm run gen:seed`. This regenerates `supabase/migrations/20261207000400_seed_reference.sql`; a test fails if you forget. Push it with `npm run db:push` as a **new** migration if the old one has already been applied. Auditors can also edit prices and factors live in the app.

## Deploy

The code lives at [github.com/vanshikaMaheshwari/dhatu](https://github.com/vanshikaMaheshwari/dhatu). Teammates added as collaborators (*Settings → Collaborators*) can push and deploy. Use a **separate** Supabase project for the public demo (seeding wipes trading data).

**1. Backend (Supabase)**
1. Create the project and follow *Setup* steps 2 to 6 above against it (`db:link`, `db:push`, `seed`).
2. *Authentication → URL Configuration*: set **Site URL** to the frontend URL from step 2 (and add it to *Redirect URLs*).

**2. Frontend (Vercel)**
1. *Add New → Project*, import the repo. Vite is detected; `vercel.json` sets the build command, output folder and SPA rewrites.
2. Node version: Vercel reads `engines.node` (22.x) from `package.json`.
3. Environment variables (Production and Preview): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_DEMO_PASSWORD`. **Never** add `SUPABASE_SERVICE_ROLE_KEY` here: anything prefixed `VITE_` ends up in the browser, and the service key is only for `npm run seed` on a teammate's machine.
4. Deploy. Every push to the main branch redeploys; pull requests get preview URLs.

Netlify works the same way (build `npm run build`, publish `dist`, add a `/* /index.html 200` redirect).

**3. Smoke test** after each deploy: log in as the demo worker, open a listed lot, accept the best offer, download the receipt; log in as the demo recycler and export the EPR CSV.

## Demo accounts

All demo accounts share the password in `VITE_DEMO_PASSWORD` (default `dhatu-demo-2026`). The login screen has one-tap buttons. **Demo data resets every time a demo account signs in.**

| Role | Email | What you see |
|---|---|---|
| Worker | worker.demo@dhatu.test | 9 lots in Seelampur: 3 listed with live bids, 1 unsold past the fallback window, the rest sold |
| Recycler | recycler.demo@dhatu.test | verified, accepts batteries; sees listed lots including battery lots |
| Repairer | repairer.demo@dhatu.test | refurbished-device jobs |
| City officer | officer.demo@dhatu.test | read-only trade totals, citizen reports |
| Auditor | auditor.demo@dhatu.test | flag queue, 2 businesses waiting for verification |

The seed also adds 11 fictional background workers and 6 fictional businesses (all marked "(sample)"). That gives about 157 lots across 8 Delhi wards, about 115 trades, 24 auditor flags, 14 citizen reports and 3 bulk pickups.

## Honest limitations

- **Prices are SAMPLE DATA.** Buyback prices, metal rates and the scrap value share are illustrative placeholders, not market rates.
- **Impact figures are ESTIMATES.** Material composition and CO2e factors are placeholders, and every `source` is marked `TODO`. They are not carbon credits.
- **Safety content needs expert review** by occupational-health specialists before field use. Dhatu deliberately covers safe handling and pre-sorting only, never dismantling.
- **No real payments.** Accepting an offer records the sale and the receipt; the buyer pays the worker on pickup, outside the app.
- **OCR accuracy is limited.** The model-code table needs verification against real device labels, and the worker always confirms or edits the suggestion.
- **Ward locations are approximate centre points**, not official boundaries.
- **Demo accounts are shared.** Two people using the same demo account at once will reset each other's data, and a demo user could change the shared password (re-run `npm run seed` to restore it).
- **Tail truncation:** a hash chain can't, on its own, detect deletion of a seller's most recent lot. Anchoring chain heads externally (for example, in periodic signed exports) is future work.
- **Raw API errors:** our functions only raise friendly codes, but an unexpected platform error could still reach the browser's network tab. The UI never displays it.
- **Receipts are in English.** jsPDF's built-in fonts cannot draw Devanagari, so the PDF uses English and "Rs."; names in other scripts are replaced by "Dhatu worker" plus a short ID. The app screens are fully Hindi.
