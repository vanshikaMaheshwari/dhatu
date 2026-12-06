// Client wrappers for the trading functions in 20261207000700_trading.sql.
// The server enforces every rule (80% floor, visibility, fallback timing);
// these just call it and type the results.
import { db } from './supabase';

export interface Offer {
  id: string;
  amount_inr: number;
  created_at: string;
  org_name: string;
  cpcb_reg_no: string | null;
  kind: 'recycler' | 'refurbisher' | 'repairer';
}

export interface LotOffers {
  status: string;
  fair_estimate_inr: number;
  min_bid_inr: number;
  fallback_after_minutes: number;
  fallback_at: string;
  bids: Offer[];
  fallback: { org_name: string; cpcb_reg_no: string | null; price_inr: number; available: boolean } | null;
}

export interface Sale {
  lot_id: string;
  receipt_no: string;
  price_inr: number;
  method: 'bid' | 'fallback' | 'repair';
  sold_at: string;
}

export interface Receipt {
  receipt_no: string;
  sold_at: string;
  method: 'bid' | 'fallback' | 'repair';
  price_inr: number;
  fair_estimate_inr: number;
  lot_id: string;
  category: string;
  category_name: string;
  model_text: string | null;
  weight_kg: number;
  quantity: number;
  is_hazardous: boolean;
  route: string;
  ward_name: string | null;
  record_hash: string;
  chain_seq: number;
  cable_unburnt_kg: number;
  impact: Record<string, unknown> | null;
  seller_name: string | null;
  seller_ref: string;
  buyer_name: string | null;
  buyer_reg_no: string | null;
  buyer_kind: string | null;
}

export interface EprRow {
  purchase_date: string;
  receipt_no: string;
  lot_id: string;
  category: string;
  quantity: number;
  weight_kg: number;
  price_inr: number;
  method: string;
  is_hazardous: boolean;
  lot_hash: string;
  seller_id: string;
  ward: string | null;
  lat: number | null;
  lng: number | null;
}

async function call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db().rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export const placeBid = (lotId: string, amount: number) =>
  call<{ id: string; amount_inr: number; min_bid_inr: number }>('place_bid', { p_lot_id: lotId, p_amount: amount });
export const withdrawBid = (lotId: string) => call<void>('withdraw_bid', { p_lot_id: lotId });
export const lotOffers = (lotId: string) => call<LotOffers>('lot_offers', { p_lot_id: lotId });
export const acceptBid = (bidId: string) => call<Sale>('accept_bid', { p_bid_id: bidId });
export const acceptFallback = (lotId: string) => call<Sale>('accept_fallback', { p_lot_id: lotId });
export const tradeReceipt = (lotId: string) => call<Receipt>('trade_receipt', { p_lot_id: lotId });
export const eprPurchases = () => call<EprRow[]>('epr_purchases', {});
