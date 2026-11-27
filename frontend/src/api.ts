import type {
  Alert,
  BulkItemsResult,
  BulkRemoveResult,
  CatalogGroup,
  CatalogItem,
  CatalogMeta,
  CatalogPage,
  Deal,
  DealsStats,
  FilterRule,
  FilterRuleInput,
  Health,
  ItemDetail,
  Profile,
  WatchItem,
} from "./types";

// Адрес бэкенда: window.__PROTOKOL_API__ (меняется без пересборки, см. public/config.js),
// иначе VITE_API_URL из .env, иначе локальный порт по умолчанию.
const RUNTIME_API = (window as unknown as { __PROTOKOL_API__?: string }).__PROTOKOL_API__;
const API_URL = (RUNTIME_API ?? import.meta.env.VITE_API_URL ?? "http://127.0.0.1:8000").replace(
  /\/$/,
  "",
);

export const API_BASE = `${API_URL}/api`;
export const WS_BASE = API_URL.replace(/^http/, "ws");
export const GRAPHQL_URL = `${API_URL}/graphql`;

const USER_KEY = "stalzone_user_id";

export function getUserId(): string {
  const existing = window.localStorage.getItem(USER_KEY);
  if (existing) return existing;
  const generated = `user-${Math.random().toString(36).slice(2, 8)}`;
  window.localStorage.setItem(USER_KEY, generated);
  return generated;
}

export function setUserId(value: string): void {
  window.localStorage.setItem(USER_KEY, value.trim() || "demo-user");
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      "X-User-Id": getUserId(),
      ...(init.headers ?? {}),
    },
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`${response.status}: ${text || response.statusText}`);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export const api = {
  health: () => request<Health>("/system/health"),
  config: () => request<Record<string, unknown>>("/system/config"),
  scan: () => request<{ scanned: number }>("/system/scan", { method: "POST" }),

  deals: (params: { min_margin_pct?: number; verdict?: string; limit?: number } = {}) => {
    const search = new URLSearchParams();
    if (params.min_margin_pct) search.set("min_margin_pct", String(params.min_margin_pct));
    if (params.verdict) search.set("verdict", params.verdict);
    if (params.limit) search.set("limit", String(params.limit));
    const query = search.toString();
    return request<Deal[]>(`/deals${query ? `?${query}` : ""}`);
  },
  stats: () => request<DealsStats>("/deals/stats"),

  items: () => request<WatchItem[]>("/items"),
  item: (itemId: string) => request<ItemDetail>(`/items/${encodeURIComponent(itemId)}`),
  addItem: (itemId: string, title = "") =>
    request<WatchItem>("/items", { method: "POST", body: JSON.stringify({ item_id: itemId, title }) }),
  addItemsBulk: (itemIds: string[]) =>
    request<BulkItemsResult>("/items/bulk", { method: "POST", body: JSON.stringify({ item_ids: itemIds }) }),
  removeItemsBulk: (itemIds: string[] = []) =>
    request<BulkRemoveResult>("/items/bulk-remove", { method: "POST", body: JSON.stringify({ item_ids: itemIds }) }),
  removeItem: (itemId: string) =>
    request<void>(`/items/${encodeURIComponent(itemId)}`, { method: "DELETE" }),
  refreshItem: (itemId: string) =>
    request<{ status: string }>(`/items/${encodeURIComponent(itemId)}/refresh`, { method: "POST" }),

  catalog: (params: {
    search?: string;
    group?: string;
    trackedOnly?: boolean;
    tier?: number | null;
    sort?: string;
    offset?: number;
    limit?: number;
  } = {}) => {
    const search = new URLSearchParams();
    if (params.search) search.set("search", params.search);
    if (params.group) search.set("group", params.group);
    if (params.trackedOnly) search.set("tracked_only", "true");
    if (params.tier) search.set("tier", String(params.tier));
    if (params.sort) search.set("sort", params.sort);
    if (params.offset) search.set("offset", String(params.offset));
    if (params.limit) search.set("limit", String(params.limit));
    const query = search.toString();
    return request<CatalogPage>(`/catalog${query ? `?${query}` : ""}`);
  },
  catalogGroups: () => request<CatalogGroup[]>("/catalog/groups"),
  catalogMeta: () => request<CatalogMeta>("/catalog/meta"),
  catalogIds: (params: { search?: string; group?: string; trackedOnly?: boolean; tier?: number | null } = {}) => {
    const search = new URLSearchParams();
    if (params.search) search.set("search", params.search);
    if (params.group) search.set("group", params.group);
    if (params.trackedOnly) search.set("tracked_only", "true");
    if (params.tier) search.set("tier", String(params.tier));
    const query = search.toString();
    return request<{ ids: string[]; total: number }>(`/catalog/ids${query ? `?${query}` : ""}`);
  },
  catalogByIds: (ids: string[]) => {
    if (!ids.length) return Promise.resolve([] as CatalogItem[]);
    const chunk = ids.slice(0, 300).map(encodeURIComponent).join(",");
    return request<CatalogItem[]>(`/catalog/by-ids?ids=${chunk}`);
  },

  filters: () => request<FilterRule[]>("/filters"),
  createFilter: (input: FilterRuleInput) =>
    request<FilterRule>("/filters", { method: "POST", body: JSON.stringify(input) }),
  deleteFilter: (id: number) => request<void>(`/filters/${id}`, { method: "DELETE" }),

  alerts: (unreadOnly = false) => request<Alert[]>(`/alerts?unread_only=${unreadOnly}`),
  unreadCount: () => request<{ unread: number }>("/alerts/unread-count"),
  markRead: (id: number) => request<Alert>(`/alerts/${id}/read`, { method: "POST" }),
  readAll: () => request<void>("/alerts/read-all", { method: "POST" }),

  profile: () => request<Profile>("/uploads/profile"),
  uploadAvatar: async (file: File) => {
    const form = new FormData();
    form.append("file", file);
    const response = await fetch(`${API_BASE}/uploads/avatar`, {
      method: "POST",
      headers: { "X-User-Id": getUserId() },
      body: form,
    });
    if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`);
    return (await response.json()) as Profile;
  },
};

export function formatMoney(value: number): string {
  return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 }).format(Math.round(value));
}

/** Короткий формат для больших сумм: 32 млн, 4,9 млн, 380 тыс. */
export function formatMoneyShort(value: number): string {
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1).replace(".", ",")} млрд`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(".", ",")} млн`;
  if (value >= 10_000) return `${Math.round(value / 1000)} тыс.`;
  return formatMoney(value);
}

export function formatPercent(value: number): string {
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(1)}%`;
}

export function formatTime(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function formatAge(seconds: number | null): string {
  if (seconds === null || seconds === undefined) return "—";
  if (seconds < 60) return `${Math.round(seconds)} с`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} мин`;
  return `${(seconds / 3600).toFixed(1)} ч`;
}
