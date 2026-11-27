export type Verdict = "buy" | "watch" | "skip";

export interface Quote {
  buy_price: number;
  sell_target: number;
  net_sell: number;
  fee_pct: number;
  margin_pct: number;
  margin_abs: number;
  median_price: number;
  p25_price: number;
  p75_price: number;
  lots_count: number;
  competition: number;
  sales_per_day: number;
  liquidity_score: number;
  verdict: Verdict;
  quality: number;
  quality_label: string;
  level: number;
}

export interface Deal {
  key: string;
  item_id: string;
  title: string;
  category: string;
  group: string;
  icon_url: string;
  quality: number;
  quality_label: string;
  level: number;
  level_band: number;
  level_label: string;
  quote: Quote;
  updated_at: string | null;
  stale_seconds: number | null;
}

export interface Lot {
  lot_id: string;
  amount: number;
  total_price: number;
  unit_price: number;
}

export interface PricePoint {
  ts: string;
  median_price: number;
  buy_price: number;
  sell_target: number;
  lots_count: number;
}

export interface WatchItem {
  id: number;
  item_id: string;
  title: string;
  category: string;
  icon_url: string;
  enabled: boolean;
  priority: number;
}

export interface ItemDetail {
  item: WatchItem;
  quote: Quote | null;
  lots: Lot[];
  history: PricePoint[];
  updated_at: string | null;
}

export interface FilterRule {
  id: number;
  user_id: string;
  name: string;
  min_margin_pct: number;
  min_sales_per_day: number;
  max_competition: number;
  category_prefix: string;
  item_ids: string[];
  enabled: boolean;
  created_at: string;
}

export interface FilterRuleInput {
  name: string;
  min_margin_pct: number;
  min_sales_per_day: number;
  max_competition: number;
  category_prefix: string;
  item_ids: string[];
  enabled: boolean;
}

export interface CatalogItem {
  id: string;
  title: string;
  category: string;
  group: string;
  subgroup: string;
  base_price: number;
  price_min: number;
  liquidity: number;
  icon_url: string;
  tracked: boolean;
  estimated: boolean;
  tier_kind: "rank" | "rarity" | "";
  tier_label: string;
  tier_value: number;
  tier_estimated: boolean;
}

export interface CatalogGroup {
  group: string;
  count: number;
}

export interface CatalogPage {
  items: CatalogItem[];
  total: number;
  offset: number;
  limit: number;
  tracked_total: number;
  catalog_total: number;
}

export interface CatalogMeta {
  source: string;
  fetched_at: string;
  prices_fetched_at?: string;
  items: number;
  items_with_prices?: number;
  price_estimated: number;
  price_min: number;
  price_median: number;
  price_max: number;
  prices_above_1m?: number;
  prices_above_100m?: number;
}

export interface BulkItemsResult {
  added: number;
  skipped: number;
  total_tracked: number;
}

export interface BulkRemoveResult {
  removed: number;
  total_tracked: number;
}

export interface Alert {
  id: number;
  user_id: string;
  filter_id: number | null;
  item_id: string;
  title: string;
  margin_pct: number;
  buy_price: number;
  sell_price: number;
  is_read: boolean;
  created_at: string;
}

export interface Health {
  status: string;
  version: string;
  data_source: string;
  region: string;
  ingestion_enabled: boolean;
  scan_interval_seconds: number;
  last_scan_at: string | null;
  last_scan_duration_ms: number | null;
  scans_total: number;
  items_tracked: number;
  sse_clients: number;
  ws_connections: number;
  database: string;
}

export interface DealsStats {
  items_tracked: number;
  items_with_data: number;
  rows_total: number;
  profitable_rows: number;
  unprofitable_rows: number;
  deals_total: number;
  avg_margin_pct: number;
  median_margin_pct: number;
  best_margin_pct: number;
  worst_margin_pct: number;
  last_scan_at: string | null;
  scan_stats: { scanned: number; deals: number; alerts: number; errors: number; duration_ms: number } | null;
}

export interface Profile {
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  avatar_version: number;
}

export interface ScanSummary {
  scanned: number;
  deals: number;
  alerts: number;
  errors: number;
  duration_ms: number;
  at: string;
  source: string;
  scans_total: number;
}
