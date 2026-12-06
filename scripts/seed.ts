// Seeds a Supabase project with demo accounts and the Delhi demo world.
//
//   1. Creates (or updates) an auth user for every person in scripts/people.ts.
//      Demo accounts get VITE_DEMO_PASSWORD; background people get a random
//      password nobody knows.
//   2. Calls public.seed_world(people), which WIPES transactional data and
//      regenerates lots, bids, trades, flags, reports and pickups.
//
// Usage: npm run seed   (needs VITE_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY in .env)
import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { createClient, type User } from '@supabase/supabase-js';
import { SEED_PEOPLE } from './people';
import { DEFAULT_DEMO_PASSWORD } from '../src/config/demo-accounts';

const url = process.env.VITE_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const demoPassword = process.env.VITE_DEMO_PASSWORD || DEFAULT_DEMO_PASSWORD;

if (!url || !serviceKey) {
  console.error('Missing VITE_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Copy .env.example to .env and fill them in.');
  process.exit(1);
}

const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

async function allUsers(): Promise<User[]> {
  const users: User[] = [];
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    users.push(...data.users);
    if (data.users.length < 1000) return users;
  }
}

async function main() {
  const existing = new Map((await allUsers()).map((u) => [u.email?.toLowerCase(), u]));
  const people: (typeof SEED_PEOPLE[number] & { id: string })[] = [];

  for (const p of SEED_PEOPLE) {
    const password = p.is_demo ? demoPassword : randomBytes(18).toString('base64url');
    const found = existing.get(p.email.toLowerCase());
    let id: string;
    if (found) {
      const { error } = await admin.auth.admin.updateUserById(found.id, {
        password, email_confirm: true, user_metadata: { display_name: p.display_name },
      });
      if (error) throw error;
      id = found.id;
    } else {
      const { data, error } = await admin.auth.admin.createUser({
        email: p.email, password, email_confirm: true, user_metadata: { display_name: p.display_name },
      });
      if (error) throw error;
      id = data.user.id;
    }
    people.push({ ...p, id });
    process.stdout.write('.');
  }
  console.log(`\n${people.length} accounts ready.`);

  const { data, error } = await admin.rpc('seed_world', { p_people: people });
  if (error) throw error;
  console.log('Seeded demo world:', data);
  console.log(`\nDemo accounts (password: ${demoPassword}):`);
  for (const p of people.filter((x) => x.is_demo)) console.log(`  ${p.role.padEnd(9)} ${p.email}`);
}

main().catch((e) => {
  console.error('Seeding failed:', e.message ?? e);
  process.exit(1);
});
