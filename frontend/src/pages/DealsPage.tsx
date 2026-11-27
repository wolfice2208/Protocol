import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, formatAge, formatMoney, formatPercent, formatTime } from "../api";
import { HelpTip, ItemIcon, Layout, MarginExplainer, Stat, StatusDot, TierBadge, VerdictBadge } from "../components";
import { useServerEvents } from "../hooks";
import type { Deal, DealsStats, ScanSummary, WatchItem } from "../types";

type VerdictFilter = "all" | "buy" | "watch";
type SortKey = "margin" | "quality_desc" | "quality_asc" | "level_desc" | "price_desc" | "title";

const QUALITY_OPTIONS = [
  "Обычное",
  "Необычное",
  "Особое",
  "Редкое",
  "Исключительное",
  "Легендарное",
  "Уникальное",
];

// Прокачка артефакта: +0…+15, удобно смотреть диапазонами.
// band — индекс диапазона, который приходит с бэкенда (0–5 / 5–10 / 10–15).
const LEVEL_BANDS: Array<{ value: number; label: string; band: number }> = [
  { value: 1, label: "Прокачка 0–5", band: 0 },
  { value: 2, label: "Прокачка 5–10", band: 1 },
  { value: 3, label: "Прокачка 10–15", band: 2 },
];

const SORT_OPTIONS: Array<{ value: SortKey; label: string }> = [
  { value: "margin", label: "По марже" },
  { value: "quality_desc", label: "Качество: от высшего" },
  { value: "quality_asc", label: "Качество: от низшего" },
  { value: "level_desc", label: "Прокачка: от высокой" },
  { value: "price_desc", label: "Цена выкупа: дороже" },
  { value: "title", label: "По названию" },
];

export default function DealsPage() {
  const navigate = useNavigate();
  const [deals, setDeals] = useState<Deal[]>([]);
  const [stats, setStats] = useState<DealsStats | null>(null);
  const [items, setItems] = useState<WatchItem[]>([]);
  const [minMargin, setMinMargin] = useState(-100);
  const [verdict, setVerdict] = useState<VerdictFilter>("all");
  const [quality, setQuality] = useState(0);
  const [levelBand, setLevelBand] = useState(0);
  const [sort, setSort] = useState<SortKey>("margin");
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [lastEventAt, setLastEventAt] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [nextDeals, nextStats, nextItems] = await Promise.all([
        api.deals({ limit: 2000 }),
        api.stats(),
        api.items(),
      ]);
      setDeals(nextDeals);
      setStats(nextStats);
      setItems(nextItems);
      setError("");
    } catch (cause) {
      setError(String(cause));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const connected = useServerEvents((type, data) => {
    setLastEventAt(new Date().toISOString());
    if (type === "deal") {
      const deal = data as Deal;
      setDeals((prev) => {
        const index = prev.findIndex((row) => row.key === deal.key);
        if (index === -1) return [...prev, deal];
        const copy = [...prev];
        copy[index] = deal;
        return copy;
      });
    } else if (type === "scan") {
      const summary = data as ScanSummary;
      setStats((prev) =>
        prev
          ? {
              ...prev,
              last_scan_at: summary.at,
              scan_stats: {
                scanned: summary.scanned,
                deals: summary.deals,
                alerts: summary.alerts,
                errors: summary.errors,
                duration_ms: summary.duration_ms,
              },
            }
          : prev,
      );
    }
  });

  const qualityCounts = useMemo(() => {
    const counts = new Map<number, number>();
    for (const deal of deals) {
      if (deal.quality) counts.set(deal.quality, (counts.get(deal.quality) ?? 0) + 1);
    }
    return counts;
  }, [deals]);

  const levelCounts = useMemo(() => {
    const counts = new Map<number, number>();
    for (const deal of deals) {
      if (!deal.quality) continue;
      counts.set(deal.level_band, (counts.get(deal.level_band) ?? 0) + 1);
    }
    return counts;
  }, [deals]);

  const activeBand = LEVEL_BANDS.find((band) => band.value === levelBand) ?? null;

  const visible = useMemo(() => {
    const text = query.trim().toLowerCase();
    const rows = deals
      .filter((deal) => deal.quote.margin_pct >= minMargin)
      .filter((deal) => (verdict === "all" ? true : deal.quote.verdict === verdict))
      .filter((deal) => (quality === 0 ? true : deal.quality === quality))
      .filter((deal) => (activeBand ? deal.quality > 0 && deal.level_band === activeBand.band : true))
      .filter((deal) =>
        text ? deal.title.toLowerCase().includes(text) || deal.item_id.toLowerCase().includes(text) : true,
      );

    if (activeBand) {
      // выбран диапазон прокачки — показываем его по возрастанию уровня
      rows.sort((a, b) => a.level - b.level || b.quote.margin_pct - a.quote.margin_pct);
      return rows;
    }

    switch (sort) {
      case "quality_desc":
        rows.sort((a, b) => (b.quality || 0) - (a.quality || 0) || b.quote.margin_pct - a.quote.margin_pct);
        break;
      case "quality_asc":
        rows.sort((a, b) => (a.quality || 0) - (b.quality || 0) || b.quote.margin_pct - a.quote.margin_pct);
        break;
      case "level_desc":
        rows.sort((a, b) => (b.level || 0) - (a.level || 0) || b.quote.margin_pct - a.quote.margin_pct);
        break;
      case "price_desc":
        rows.sort((a, b) => b.quote.buy_price - a.quote.buy_price);
        break;
      case "title":
        rows.sort((a, b) => a.title.localeCompare(b.title, "ru"));
        break;
      default:
        rows.sort((a, b) => b.quote.margin_pct - a.quote.margin_pct);
    }
    return rows;
  }, [deals, minMargin, verdict, quality, activeBand, sort, query]);

  // Сколько всего лотов выбранного качества (без учёта порога маржи) —
  // чтобы было видно, что фильтр не «сломан», а упирается в порог.
  const qualityTotal = quality === 0 ? 0 : qualityCounts.get(quality) ?? 0;

  const forceScan = async () => {
    setBusy(true);
    try {
      await api.scan();
      await refresh();
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Layout>
      <section className="stats-row">
        <Stat
          label="Предметов под наблюдением"
          value={stats?.items_tracked ?? items.length}
          hint={
            stats
              ? `свежие данные по ${stats.items_with_data} · обход идёт по кругу`
              : "обход идёт в фоне, цены обновляются сами"
          }
        />
        <Stat
          label="Сигналов «выкупать»"
          value={stats?.deals_total ?? "—"}
          help="Лоты, проходящие порог маржи и ликвидности. Ниже в ленте показываются и убыточные — чтобы видеть полную картину рынка"
        />
        <Stat
          label="Медианная маржа"
          value={stats ? formatPercent(stats.median_margin_pct) : "—"}
          hint={
            stats
              ? `выгодных ${stats.profitable_rows} · убыточных ${stats.unprofitable_rows}`
              : undefined
          }
          help="Медиана маржи по всем строкам ленты, включая убыточные: средняя сильно искажается дешёвыми «мусорными» лотами"
        />
        <Stat
          label="Последний обход"
          value={stats ? formatTime(stats.last_scan_at) : "—"}
          hint={
            stats?.scan_stats
              ? `${stats.scan_stats.scanned} предметов за ${stats.scan_stats.duration_ms.toFixed(0)} мс`
              : undefined
          }
        />
      </section>

      <MarginExplainer />

      <section className="panel">
        <div className="panel-head">
          <h2>Лента лотов</h2>
          <div className="panel-tools">
            <StatusDot connected={connected} label="обновления" />
            {lastEventAt ? <span className="muted small">последнее: {formatTime(lastEventAt)}</span> : null}
            <button type="button" className="ghost" onClick={forceScan} disabled={busy}>
              Обновить сейчас
            </button>
          </div>
        </div>

        <div className="toolbar">
          <input
            className="search"
            type="search"
            placeholder="Поиск по названию предмета"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <label className="range">
            <span>
              Маржа от <strong>{minMargin}%</strong>
            </span>
            <input
              type="range"
              min={-100}
              max={200}
              step={5}
              value={minMargin}
              onChange={(event) => setMinMargin(Number(event.target.value))}
            />
          </label>
          <div className="margin-presets">
            <button type="button" className="ghost small" onClick={() => setMinMargin(-100)}>
              Все
            </button>
            <button type="button" className="ghost small" onClick={() => setMinMargin(0)}>
              Без убытка
            </button>
            <button type="button" className="ghost small" onClick={() => setMinMargin(10)}>
              ≥10%
            </button>
            <button type="button" className="ghost small" onClick={() => setMinMargin(25)}>
              ≥25%
            </button>
          </div>
          {minMargin > -100 ? (
            <button type="button" className="ghost small" onClick={() => setMinMargin(-100)}>
              Все лоты
            </button>
          ) : null}
          <select value={verdict} onChange={(event) => setVerdict(event.target.value as VerdictFilter)}>
            <option value="all">Все вердикты</option>
            <option value="buy">Только «выкупать»</option>
            <option value="watch">Только «наблюдать»</option>
          </select>
          <select
            value={quality}
            onChange={(event) => {
              const next = Number(event.target.value);
              setQuality(next);
              // Качество выбирают, чтобы увидеть именно эти лоты: порог маржи
              // иначе их скрывает (у артефактов маржа часто 5–9 %).
              if (next) setMinMargin(0);
            }}
            aria-label="Качество артефакта"
          >
            <option value={0}>Любое качество</option>
            {QUALITY_OPTIONS.map((label, index) => {
              const count = qualityCounts.get(index + 1) ?? 0;
              return (
                <option key={label} value={index + 1}>
                  {label} ({count})
                </option>
              );
            })}
          </select>
          <select
            value={levelBand}
            onChange={(event) => {
              const next = Number(event.target.value);
              setLevelBand(next);
              if (next) setMinMargin(0);
            }}
            aria-label="Прокачка артефакта"
          >
            <option value={0}>Любая прокачка</option>
            {LEVEL_BANDS.map((band) => (
              <option key={band.value} value={band.value}>
                {band.label} ({levelCounts.get(band.value) ?? 0})
              </option>
            ))}
          </select>
          <select value={sort} onChange={(event) => setSort(event.target.value as SortKey)} aria-label="Сортировка">
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <span className="muted small">
            показано {visible.length} из {deals.length}
          </span>
        </div>

        {quality !== 0 && visible.length === 0 && qualityTotal > 0 ? (
          <div className="notice notice-warn">
            Лоты этого качества есть ({qualityTotal}), но они не проходят порог маржи {minMargin}%.
            <button type="button" className="ghost small notice-action" onClick={() => setMinMargin(-100)}>
              Показать все
            </button>
          </div>
        ) : null}

        {error ? <div className="error">{error}</div> : null}

        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Предмет</th>
                <th>
                  Качество
                  <HelpTip text="Качество артефакта — свойство конкретного экземпляра (ролл при выбросе), поэтому оно указано у лота, а не у предмета. У снаряжения качества нет." />
                </th>
                <th>
                  Прокачка
                  <HelpTip text="Уровень артефакта +0…+15. Диапазоны 0–5, 5–10 и 10–15 есть в фильтре «Прокачка»." />
                </th>
                <th className="num">
                  Купить за
                  <HelpTip text="Цена самой дешёвой единицы товара из активных лотов — то, за сколько его реально забрать." />
                </th>
                <th className="num">
                  Продать за
                  <HelpTip text="Типичная цена проданных лотов (75-й перцентиль за неделю) — ориентир для выставления своего лота." />
                </th>
                <th className="num">
                  Маржа
                  <HelpTip text="Прибыль после комиссии аукциона, в процентах от суммы покупки. 20% = вложил 1000 ₽, заработал 200 ₽." />
                </th>
                <th className="num">
                  Продаж/сутки
                  <HelpTip text="Ликвидность: сколько единиц товара покупают за день. Меньше 1 — товар может зависнуть." />
                </th>
                <th className="num">
                  Конкуренты
                  <HelpTip text="Сколько лотов выставлено по соседним ценам. Чем больше, тем дольше ждать покупателя." />
                </th>
                <th className="num">
                  Лотов
                  <HelpTip text="Сколько лотов сейчас выставлено на аукционе." />
                </th>
                <th>Обновлено</th>
                <th>Вердикт</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((deal) => {
                const stale = (deal.stale_seconds ?? 0) > 180;
                return (
                  <tr
                    key={deal.key}
                    className={`clickable ${stale ? "row-stale" : ""}`}
                    onClick={() => navigate(`/items/${deal.item_id}`)}
                  >
                    <td>
                      <div className="item-cell">
                        <ItemIcon url={deal.icon_url} title={deal.title} />
                        <div>
                          <div className="item-title">{deal.title}</div>
                          <div className="muted small">{deal.group || deal.category || "—"}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      {deal.quality_label ? (
                        <TierBadge
                          label={deal.quality_label}
                          value={deal.quality}
                          kind="rarity"
                        />
                      ) : (
                        <span className="muted small">—</span>
                      )}
                    </td>
                    <td>
                      {deal.level_label ? (
                        <span className="level-badge">{deal.level_label}</span>
                      ) : (
                        <span className="muted small">—</span>
                      )}
                    </td>
                    <td className="num">{formatMoney(deal.quote.buy_price)} ₽</td>
                    <td className="num">{formatMoney(deal.quote.sell_target)} ₽</td>
                    <td
                      className={`num margin ${deal.quote.margin_pct >= 25 ? "hot" : ""} ${
                        deal.quote.margin_pct < 0 ? "negative" : ""
                      }`}
                    >
                      {formatPercent(deal.quote.margin_pct)}
                    </td>
                    <td className="num">{deal.quote.sales_per_day.toFixed(1)}</td>
                    <td className="num">{deal.quote.competition}</td>
                    <td className="num">{deal.quote.lots_count}</td>
                    <td className="muted small">{formatAge(deal.stale_seconds)} назад</td>
                    <td>
                      <VerdictBadge verdict={deal.quote.verdict} />
                    </td>
                  </tr>
                );
              })}
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={11} className="empty">
                    Под такие условия лотов нет. Снизьте порог маржи или сбросьте фильтры.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        <div className="panel-foot">
          <span className="muted small">
            Отслеживается {items.length} предметов. Список можно изменить на экране{" "}
            <Link to="/items">«Предметы»</Link>.
          </span>
        </div>
      </section>
    </Layout>
  );
}
