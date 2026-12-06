// Boots an in-process Postgres (PGlite), applies a Supabase stub and our real
// migrations, and offers helpers to run queries as a given role / user, the
// same way PostgREST does (SET ROLE + request.jwt.claims).
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

const root = resolve(__dirname, '../..');
const migrationsDir = join(root, 'supabase/migrations');

export type Db = PGlite;

export async function createDb(): Promise<Db> {
  const db = new PGlite();
  await db.exec(readFileSync(join(__dirname, 'supabase-stub.sql'), 'utf8'));
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql') && !f.includes('_storage'))
    .sort();
  for (const f of files) {
    try {
      await db.exec(readFileSync(join(migrationsDir, f), 'utf8'));
    } catch (e) {
      throw new Error(`Migration ${f} failed: ${(e as Error).message}`);
    }
  }
  return db;
}

/** Creates an auth user (fires the signup trigger) and returns its id. */
export async function createUser(db: Db, meta: Record<string, unknown> = {}): Promise<string> {
  const id = randomUUID();
  await db.query('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)', [
    id, `${id}@test.local`, JSON.stringify(meta),
  ]);
  return id;
}

export interface SeededDb {
  db: Db;
  /** email -> user id */
  ids: Record<string, string>;
}

/** Fresh database with migrations applied and the full demo world seeded. */
export async function createSeededDb(): Promise<SeededDb> {
  const { SEED_PEOPLE } = await import('../../scripts/people');
  const db = await createDb();
  const ids: Record<string, string> = {};
  const people = [];
  for (const p of SEED_PEOPLE) {
    const id = await createUser(db, { display_name: p.display_name });
    ids[p.email] = id;
    people.push({ ...p, id });
  }
  await db.query('select public.seed_world($1::jsonb)', [JSON.stringify(people)]);
  return { db, ids };
}

/** Runs fn inside a transaction as the given Postgres role, optionally as a user. */
export async function as<T>(
  db: Db,
  role: 'anon' | 'authenticated' | 'service_role',
  userId: string | null,
  fn: (tx: { query: <R = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<R[]> }) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    const claims = JSON.stringify(userId ? { sub: userId, role } : { role });
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [claims]);
    await tx.exec(`set local role ${role}`);
    return fn({
      query: async <R,>(sql: string, params: unknown[] = []) => (await tx.query<R>(sql, params)).rows,
    });
  });
}

/** Expects the promise to reject with a Postgres error whose code matches. */
export async function expectPgError(p: Promise<unknown>, code: string | RegExp): Promise<void> {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; message?: string };
    const got = err.code ?? '';
    const ok = typeof code === 'string' ? got === code : code.test(got) || code.test(err.message ?? '');
    if (!ok) throw new Error(`Expected error ${code}, got ${got}: ${err.message}`);
    return;
  }
  throw new Error(`Expected error ${code}, but the query succeeded`);
}
