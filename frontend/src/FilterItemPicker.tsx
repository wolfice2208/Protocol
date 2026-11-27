import { useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { ItemIcon } from "./components";
import type { CatalogGroup, CatalogItem } from "./types";

interface Props {
  selected: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}

/**
 * Выбор предметов галочками. Каталог аукциона — 2367 позиций, поэтому
 * поиск идёт на сервере, а в списке показываются первые 60 совпадений.
 * Пустой выбор = фильтр применяется ко всем отслеживаемым предметам.
 */
export default function FilterItemPicker({ selected, onChange, disabled }: Props) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("");
  const [groups, setGroups] = useState<CatalogGroup[]>([]);
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [known, setKnown] = useState<Record<string, CatalogItem>>({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api.catalogGroups().then(setGroups).catch(() => setGroups([]));
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .catalog({ search, group, limit: 60 })
      .then((page) => {
        if (cancelled) return;
        setItems(page.items);
        setTotal(page.total);
        setKnown((prev) => {
          const next = { ...prev };
          for (const item of page.items) next[item.id] = item;
          return next;
        });
      })
      .catch(() => {
        if (!cancelled) {
          setItems([]);
          setTotal(0);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [search, group]);

  // Догружаем названия и иконки для выбранных, которых нет в текущей выдаче.
  useEffect(() => {
    const missing = selected.filter((id) => !known[id]);
    if (!missing.length) return;
    let cancelled = false;
    api
      .catalogByIds(missing)
      .then((rows) => {
        if (cancelled || !rows.length) return;
        setKnown((prev) => {
          const next = { ...prev };
          for (const item of rows) next[item.id] = item;
          return next;
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [selected, known]);

  const selectedSet = useMemo(() => new Set(selected), [selected]);

  const toggle = (id: string) => {
    if (selectedSet.has(id)) {
      onChange(selected.filter((value) => value !== id));
    } else {
      onChange([...selected, id]);
    }
  };

  const selectedList = selected.map((id) => known[id]).filter(Boolean) as CatalogItem[];

  return (
    <div className="picker">
      <div className="picker-toolbar">
        <input
          type="search"
          placeholder="Поиск предмета по названию или ID"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          disabled={disabled}
        />
        <select value={group} onChange={(event) => setGroup(event.target.value)} disabled={disabled}>
          <option value="">Все группы</option>
          {groups.map((row) => (
            <option key={row.group} value={row.group}>
              {row.group} ({row.count})
            </option>
          ))}
        </select>
        <button type="button" className="ghost small" onClick={() => onChange([])} disabled={disabled}>
          Снять отметки
        </button>
      </div>

      <div className="picker-summary">
        {selected.length === 0
          ? "Ничего не отмечено — фильтр применяется ко всем отслеживаемым предметам."
          : `Отмечено предметов: ${selected.length}`}
      </div>

      {selected.length > 0 ? (
        <div className="chips picker-chips">
          {selectedList.map((item) => (
            <span className="chip" key={item.id}>
              <ItemIcon url={item.icon_url} title={item.title} size={16} />
              <span className="chip-title">{item.title}</span>
              <button
                type="button"
                className="chip-remove"
                onClick={() => toggle(item.id)}
                title="Убрать"
                disabled={disabled}
              >
                ×
              </button>
            </span>
          ))}
          {selectedList.length < selected.length ? (
            <span className="muted small">и ещё {selected.length - selectedList.length}…</span>
          ) : null}
        </div>
      ) : null}

      <div className="picker-list">
        {loading && items.length === 0 ? <div className="muted small">Загрузка…</div> : null}
        {items.map((item) => {
          const checked = selectedSet.has(item.id);
          return (
            <label key={item.id} className={`picker-row ${checked ? "picker-row-on" : ""}`}>
              <input type="checkbox" checked={checked} onChange={() => toggle(item.id)} disabled={disabled} />
              <ItemIcon url={item.icon_url} title={item.title} size={22} />
              <span className="picker-title">{item.title}</span>
              <span className="muted small">{item.subgroup}</span>
              {!item.tracked ? <span className="tag">не в мониторинге</span> : null}
            </label>
          );
        })}
        {!loading && items.length === 0 ? <div className="muted empty">Ничего не найдено.</div> : null}
      </div>

      {total > items.length ? (
        <div className="muted small picker-more">
          Показано {items.length} из {total}. Уточните поиск, чтобы найти нужный предмет.
        </div>
      ) : null}
    </div>
  );
}
