import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, formatMoneyShort } from "../api";
import { HelpTip, ItemIcon, Layout, Stat, TierBadge } from "../components";
import type { CatalogGroup, CatalogMeta, CatalogPage as CatalogPageData } from "../types";

const PAGE_SIZE = 50;

const RANK_LABELS = ["Новобранец", "Сталкер", "Ветеран", "Мастер", "Легенда"];

type SortKey = "default" | "title" | "price_asc" | "price_desc" | "tier_desc" | "tier_asc";

const SORT_OPTIONS: Array<{ value: SortKey; label: string }> = [
  { value: "default", label: "По умолчанию (группы)" },
  { value: "title", label: "По названию" },
  { value: "price_asc", label: "Цена: сначала дешёвые" },
  { value: "price_desc", label: "Цена: сначала дорогие" },
  { value: "tier_desc", label: "Качество: от высшего" },
  { value: "tier_asc", label: "Качество: от низшего" },
];

export default function CatalogPage() {
  const [data, setData] = useState<CatalogPageData | null>(null);
  const [groups, setGroups] = useState<CatalogGroup[]>([]);
  const [meta, setMeta] = useState<CatalogMeta | null>(null);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("");
  const [onlyTracked, setOnlyTracked] = useState(false);
  const [sort, setSort] = useState<SortKey>("default");
  const [tier, setTier] = useState<number | null>(null);
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirming, setConfirming] = useState<"untrack" | null>(null);

  // Поиск с задержкой: не дёргаем сервер на каждую букву.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(query.trim());
      setOffset(0);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  const load = useCallback(async () => {
    try {
      const [page, catalogGroups, catalogMeta] = await Promise.all([
        api.catalog({ search, group, trackedOnly: onlyTracked, tier, sort, offset, limit: PAGE_SIZE }),
        api.catalogGroups(),
        api.catalogMeta(),
      ]);
      setData(page);
      setGroups(catalogGroups);
      setMeta(catalogMeta);
      setError("");
    } catch (cause) {
      setError(String(cause));
    }
  }, [search, group, onlyTracked, tier, sort, offset]);

  useEffect(() => {
    void load();
  }, [load]);

  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageNumber = Math.floor(offset / PAGE_SIZE) + 1;

  const isArtifacts = group === "Артефакты";
  const tierLabels = RANK_LABELS;
  const tierColumnTitle = "Качество";

  const toggle = async (itemId: string, tracked: boolean) => {
    setBusy(true);
    setError("");
    setNotice("");
    setData((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((row) => (row.id === itemId ? { ...row, tracked: !tracked } : row)),
            tracked_total: prev.tracked_total + (tracked ? -1 : 1),
          }
        : prev,
    );
    try {
      if (tracked) {
        await api.removeItem(itemId);
      } else {
        await api.addItemsBulk([itemId]);
      }
    } catch (cause) {
      setError(String(cause));
      await load();
    } finally {
      setBusy(false);
    }
  };

  const trackAllFiltered = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { ids } = await api.catalogIds({ search, group, trackedOnly: onlyTracked, tier });
      if (!ids.length) {
        setNotice("Под текущие условия предметов нет.");
        return;
      }
      const result = await api.addItemsBulk(ids);
      setNotice(
        `Добавлено в мониторинг: ${result.added}. Всего отслеживается: ${result.total_tracked} из ${data?.catalog_total ?? "—"}.`,
      );
      await load();
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  const untrackAllFiltered = async () => {
    setConfirming(null);
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { ids } = await api.catalogIds({ search, group, trackedOnly: onlyTracked, tier: null });
      const result = await api.removeItemsBulk(ids);
      setNotice(`Снято с мониторинга: ${result.removed}. Осталось отслеживаемых: ${result.total_tracked}.`);
      await load();
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  const filteredLabel = useMemo(() => {
    if (search || group || onlyTracked || tier) return "в выборке";
    return "в каталоге";
  }, [search, group, onlyTracked, tier]);

  return (
    <Layout>
      <section className="stats-row">
        <Stat
          label="Предметов на аукционе"
          value={data?.catalog_total ?? "—"}
          help="Только те предметы, которые игра разрешает покупать и продавать: флаг «на аукционе» из официальной базы + актуальные рыночные цены"
        />
        <Stat label="Отслеживается" value={data?.tracked_total ?? "—"} hint="эти предметы обходит воркер" />
        <Stat label="Групп" value={groups.length} hint="оружие, броня, артефакты и т.д." />
        <Stat
          label="Найдено"
          value={total}
          hint={search || group || onlyTracked || tier ? "с учётом поиска и фильтров" : "весь ассортимент"}
        />
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Ассортимент аукциона</h2>
          <span className="muted small">
            {meta?.fetched_at
              ? `цены на ${new Date(meta.prices_fetched_at || meta.fetched_at).toLocaleDateString("ru-RU")} · медиана ${formatMoneyShort(meta.price_median)} ₽ · максимум ${formatMoneyShort(meta.price_max)} ₽`
              : "галочка = предмет в мониторинге и доступен в фильтрах"}
          </span>
        </div>

        <div className="toolbar">
          <input
            className="search"
            type="search"
            placeholder="Поиск по названию или ID"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <select
            value={group}
            onChange={(event) => {
              setGroup(event.target.value);
              setTier(null);
              setOffset(0);
            }}
            aria-label="Группа предметов"
          >
            <option value="">Все группы</option>
            {groups.map((row) => (
              <option key={row.group} value={row.group}>
                {row.group} ({row.count})
              </option>
            ))}
          </select>

          <select
            value={sort}
            onChange={(event) => {
              setSort(event.target.value as SortKey);
              setOffset(0);
            }}
            aria-label="Сортировка"
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>

          <select
            value={tier ?? ""}
            onChange={(event) => {
              setTier(event.target.value ? Number(event.target.value) : null);
              setOffset(0);
            }}
            aria-label="Качество снаряжения"
            disabled={isArtifacts}
            title={isArtifacts ? "У артефактов качество катается на экземпляр — смотрите колонку в ленте лотов" : undefined}
          >
            <option value="">{isArtifacts ? "качество — у лотов" : "Любое качество"}</option>
            {!isArtifacts &&
              tierLabels.map((label, index) => (
                <option key={label} value={index + 1}>
                  {label}
                </option>
              ))}
          </select>

          <label className="check">
            <input
              type="checkbox"
              checked={onlyTracked}
              onChange={(event) => {
                setOnlyTracked(event.target.checked);
                setOffset(0);
              }}
            />
            только отслеживаемые
          </label>

          <div className="toolbar-actions">
            <button type="button" onClick={() => void trackAllFiltered()} disabled={busy || total === 0}>
              Отслеживать {filteredLabel} ({total})
            </button>

            {confirming === "untrack" ? (
              <>
                <button type="button" className="danger" onClick={() => void untrackAllFiltered()} disabled={busy}>
                  Точно снять
                </button>
                <button type="button" className="ghost" onClick={() => setConfirming(null)} disabled={busy}>
                  Отмена
                </button>
              </>
            ) : (
              <button
                type="button"
                className="ghost"
                onClick={() => setConfirming("untrack")}
                disabled={busy || (data?.tracked_total ?? 0) === 0}
                title="Снять с мониторинга все предметы из текущей выборки"
              >
                Снять все
              </button>
            )}
          </div>
        </div>

        {notice ? <div className="notice">{notice}</div> : null}
        {error ? <div className="error">{error}</div> : null}
        {data && data.tracked_total === 0 ? (
          <div className="notice notice-warn">
            Мониторинг пуст: обходить нечего. Отметьте предметы галочками или нажмите «Отслеживать каталог».
          </div>
        ) : null}
        {data && data.tracked_total > 300 ? (
          <div className="notice notice-warn">
            В мониторинге {data.tracked_total} предметов — обход идёт по кругу, поэтому часть позиций
            обновляется с задержкой. Для быстрой ленты оставьте 100–150 предметов.
          </div>
        ) : null}

        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th className="col-check" aria-label="Отслеживать" />
                <th>Предмет</th>
                <th>Группа</th>
                <th>
                  {tierColumnTitle}
                  <HelpTip
                    text={
                      isArtifacts
                        ? "Качество артефакта — это ролл конкретного экземпляра (обычное … легендарное), поэтому оно указано у лотов в ленте сделок, а не у типа предмета."
                        : "Качество снаряжения — это его ранг в игре: Новобранец → Сталкер → Ветеран → Мастер → Легенда."
                    }
                  />
                </th>
                <th className="num">
                  Цена (от)
                  <HelpTip text="Минимальная реальная цена лота по данным аукциона на дату сборки каталога. Артефакты высокого качества и прокачки могут стоить десятки и сотни миллионов — это нормально." />
                </th>
                <th />
              </tr>
            </thead>
            <tbody>
              {(data?.items ?? []).map((item) => (
                <tr key={item.id} className={item.tracked ? undefined : "row-muted"}>
                  <td className="col-check">
                    <input
                      type="checkbox"
                      checked={item.tracked}
                      disabled={busy}
                      onChange={() => void toggle(item.id, item.tracked)}
                      aria-label={`Отслеживать ${item.title}`}
                    />
                  </td>
                  <td>
                    <div className="item-cell">
                      <ItemIcon url={item.icon_url} title={item.title} />
                      <div>
                        <div className="item-title">{item.title}</div>
                        <div className="muted small">{item.id}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div>{item.group}</div>
                    <div className="muted small">{item.subgroup}</div>
                  </td>
                  <td>
                    {item.tier_label ? (
                      <TierBadge
                        label={item.tier_label}
                        value={item.tier_value}
                        kind={item.tier_kind}
                        estimated={item.tier_estimated}
                      />
                    ) : isArtifacts ? (
                      <span className="muted small" title="Качество роллится на экземпляр — смотрите колонку «Качество» в ленте сделок">
                        у лотов
                      </span>
                    ) : (
                      <span className="muted small">—</span>
                    )}
                  </td>
                  <td className="num" title={item.estimated ? "Точной рыночной цены нет — медиана по группе" : undefined}>
                    {item.estimated ? "≈ " : ""}
                    {formatMoneyShort(item.price_min || item.base_price)} ₽
                  </td>
                  <td className="num">
                    {item.tracked ? (
                      <Link to={`/items/${item.id}`}>открыть</Link>
                    ) : (
                      <span className="muted small">—</span>
                    )}
                  </td>
                </tr>
              ))}
              {data && data.items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="empty">
                    Ничего не найдено. Измените поиск или сбросьте фильтры.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        <div className="pagination">
          <button
            type="button"
            className="ghost small"
            onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
            disabled={busy || offset === 0}
          >
            ← Назад
          </button>
          <span className="muted small">
            {total === 0 ? "0" : `${offset + 1}–${Math.min(offset + PAGE_SIZE, total)}`} из {total} · страница {pageNumber} из {pages}
          </span>
          <button
            type="button"
            className="ghost small"
            onClick={() => setOffset(offset + PAGE_SIZE)}
            disabled={busy || offset + PAGE_SIZE >= total}
          >
            Вперёд →
          </button>
        </div>
      </section>
    </Layout>
  );
}
