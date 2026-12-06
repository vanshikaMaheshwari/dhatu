import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_DEMO_PASSWORD } from '../config/demo-accounts';

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

/** null when .env is not set up; the app then shows a setup screen. */
export const supabase: SupabaseClient | null = url && anonKey ? createClient(url, anonKey) : null;

export const DEMO_PASSWORD = import.meta.env.VITE_DEMO_PASSWORD || DEFAULT_DEMO_PASSWORD;

export function db(): SupabaseClient {
  if (!supabase) throw new Error('Supabase is not configured');
  return supabase;
}
