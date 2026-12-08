// Aggregated, anonymised city data for the City Officer (public.city_dashboard()).
import { db } from './supabase';

export interface CityDashboard {
  generated_at: string;
  days: number | null;
  impact_label: 'ESTIMATE';
  totals: {
    lots: number; weight_kg: number; lots_formal: number; kg_formal: number; paid_to_workers_inr: number;
    materials_kg: number; co2e_kg: number; cable_unburnt_kg: number; battery_kg: number;
    devices_repaired_reused: number; workers: number;
  };
  outcomes: Record<'repaired_reused' | 'recycled' | 'unresolved', { lots: number; kg: number }>;
  cells: { lat: number; lng: number; lots: number; kg: number }[];
  cells_hidden_lots: number;
  wards: { id: string; name: string; name_hi: string | null; lat: number; lng: number; lots: number; kg: number;
           kg_formal: number; cable_unburnt_kg: number; open_reports: number }[];
  weekly: { week: string; category: string; kg: number }[];
  by_category: { category: string; lots: number; kg: number }[];
  reports: { open: number; action_taken: number; burning: number; dumping: number };
  privacy: { cell_deg: number; min_sellers_per_cell: number };
}

export async function cityDashboard(days: number | null): Promise<CityDashboard> {
  const { data, error } = await db().rpc('city_dashboard', { p_days: days });
  if (error) throw error;
  const d = data as CityDashboard;
  return {
    ...d,
    cells: d.cells.map((c) => ({ lat: Number(c.lat), lng: Number(c.lng), lots: Number(c.lots), kg: Number(c.kg) })),
    privacy: { cell_deg: Number(d.privacy.cell_deg), min_sellers_per_cell: Number(d.privacy.min_sellers_per_cell) },
  };
}
