import { useTranslation } from 'react-i18next';
import { useQuery, unwrap } from './useQuery';
import { db } from './supabase';

export interface Category {
  slug: string;
  name: string;
  name_hi: string | null;
  is_hazardous: boolean;
  is_battery: boolean;
}

export interface Ward {
  id: string;
  name: string;
  name_hi: string | null;
}

let categoryCache: Promise<Category[]> | null = null;
let wardCache: Promise<Ward[]> | null = null;

export function useCategories() {
  return useQuery(() => {
    categoryCache ??= unwrap<Category[]>(db().from('categories').select('slug, name, name_hi, is_hazardous, is_battery'));
    return categoryCache;
  }, []);
}

export function useWards() {
  return useQuery(() => {
    wardCache ??= unwrap<Ward[]>(db().from('wards').select('id, name, name_hi'));
    return wardCache;
  }, []);
}

/** Picks the Hindi name when the UI is in Hindi. */
export function useLocalName() {
  const { i18n } = useTranslation();
  return (item: { name: string; name_hi?: string | null } | undefined, fallback = '') =>
    item ? (i18n.language === 'hi' && item.name_hi ? item.name_hi : item.name) : fallback;
}
