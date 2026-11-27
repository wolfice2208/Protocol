import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, formatMoney, formatPercent, formatTime, getUserId, setUserId } from "../api";
import { HelpTip, ItemIcon, Layout, StatusDot } from "../components";
import FilterItemPicker from "../FilterItemPicker";
import { useAlertsSocket } from "../hooks";
import type { Alert, CatalogItem, FilterRule, FilterRuleInput, Profile } from "../types";

const emptyForm: FilterRuleInput = {
  name: "",
  min_margin_pct: 20,
  min_sales_per_day: 0.5,
  max_competition: 15,
  category_prefix: "",
  item_ids: [],
  enabled: true,
};

type LiveAlert = Alert & { filter_name?: string; icon_url?: string };

export default function AlertsPage() {
  const [filters, setFilters] = useState<FilterRule[]>([]);
  const [alerts, setAlerts] = useState<LiveAlert[]>([]);
  const [known, setKnown] = useState<Record<string, CatalogItem>>({});
  const [form, setForm] = useState<FilterRuleInput>(emptyForm);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [userId, setUserIdState] = useState(getUserId());
  const [userIdDraft, setUserIdDraft] = useState(getUserId());

  const load = useCallback(async () => {
    try {
      const [nextFilters, nextAlerts, nextProfile] = await Promise.all([
        api.filters(),
        api.alerts(),
        api.profile(),
      ]);
      setFilters(nextFilters);
      setAlerts(nextAlerts);
      setProfile(nextProfile);
      setError("");

      // Названия для предметов, выбранных в фильтрах.
      const ids = [...new Set(nextFilters.flatMap((rule) => rule.item_ids))];
      if (ids.length) {
        const rows = await api.catalogByIds(ids.slice(0, 300));
        setKnown((prev) => {
          const next = { ...prev };
          for (const item of rows) next[item.id] = item;
          return next;
        });
      }
    } catch (cause) {
      setError(String(cause));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const wsConnected = useAlertsSocket(userId, (payload) => {
    if (payload.type !== "alert") return;
    const incoming = payload.data as LiveAlert;
    setAlerts((prev) => (prev.some((row) => row.id === incoming.id) ? prev : [incoming, ...prev].slice(0, 100)));
  });

  const submit = async () => {
    if (!form.name.trim()) {
      setError("Придумайте название фильтра — так его будет легко узнать в списке.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.createFilter({ ...form, name: form.name.trim() });
      setForm({ ...emptyForm });
      await load();
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: number) => {
    setBusy(true);
    try {
      await api.deleteFilter(id);
      await load();
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  const markRead = async (id: number) => {
    try {
      await api.markRead(id);
      setAlerts((prev) => prev.map((row) => (row.id === id ? { ...row, is_read: true } : row)));
    } catch (cause) {
      setError(String(cause));
    }
  };

  const readAll = async () => {
    try {
      await api.readAll();
      setAlerts((prev) => prev.map((row) => ({ ...row, is_read: true })));
    } catch (cause) {
      setError(String(cause));
    }
  };

  const uploadAvatar = async (file: File) => {
    setBusy(true);
    try {
      setProfile(await api.uploadAvatar(file));
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  const applyUser = () => {
    setUserId(userIdDraft);
    setUserIdState(userIdDraft);
    window.location.reload();
  };

  const unread = alerts.filter((row) => !row.is_read).length;

  const describeItems = (rule: FilterRule) => {
    if (!rule.item_ids.length) return "все отслеживаемые предметы";
    const names = rule.item_ids.slice(0, 3).map((id) => known[id]?.title ?? id);
    const rest = rule.item_ids.length - names.length;
    return rest > 0 ? `${names.join(", ")} и ещё ${rest}` : names.join(", ");
  };

  return (
    <Layout>
      <section className="panel profile-panel">
        <div className="profile">
          <div className="avatar">
            {profile?.avatar_url ? (
              <img src={`${profile.avatar_url}&t=${profile.avatar_version}`} alt="Аватар" />
            ) : (
              <span>{userId.slice(0, 2).toUpperCase()}</span>
            )}
          </div>
          <div className="profile-body">
            <div className="profile-name">{userId}</div>
            <div className="muted small">
              Это ваш идентификатор: алерты приходят только в вашу «комнату» WebSocket, другие пользователи их
              не видят.
            </div>
            <div className="profile-controls">
              <label className="file-input">
                <input
                  type="file"
                  accept="image/*"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void uploadAvatar(file);
                  }}
                />
                <span>{busy ? "Загрузка…" : "Загрузить аватар"}</span>
              </label>
              <span className="muted small">Pillow: поворот по EXIF, кроп по центру, WebP 256×256</span>
            </div>
            <div className="profile-controls">
              <input
                value={userIdDraft}
                onChange={(event) => setUserIdDraft(event.target.value)}
                aria-label="Идентификатор пользователя"
              />
              <button type="button" className="ghost" onClick={applyUser}>
                Сменить
              </button>
              <span className="muted small">
                Для проверки персональных уведомлений откройте вторую вкладку с другим ID.
              </span>
            </div>
          </div>
        </div>
      </section>

      {error ? <div className="error">{error}</div> : null}

      <div className="two-columns">
        <section className="panel">
          <div className="panel-head">
            <h2>Новый фильтр</h2>
            <span className="muted">что считать выгодным</span>
          </div>

          <div className="form-grid">
            <label className="field">
              <span>Название</span>
              <input
                placeholder="Например: оружие с маржой от 25%"
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
              />
            </label>

            <label className="field">
              <span>
                Минимальная маржа, %
                <HelpTip text="Маржа — прибыль после комиссии аукциона, в процентах от суммы покупки. 20% значит: вложил 1000 ₽ — заработал 200 ₽." />
              </span>
              <input
                type="number"
                min={0}
                max={500}
                step={1}
                value={form.min_margin_pct}
                onChange={(event) => setForm({ ...form, min_margin_pct: Number(event.target.value) })}
              />
              <small className="muted">20% — разумный порог: покрывает просадку цены, пока товар продаётся</small>
            </label>

            <label className="field">
              <span>
                Минимум продаж в сутки
                <HelpTip text="Ликвидность: сколько единиц товара реально покупают за день. Если меньше единицы — товар может «зависнуть» на недели." />
              </span>
              <input
                type="number"
                min={0}
                step={0.1}
                value={form.min_sales_per_day}
                onChange={(event) => setForm({ ...form, min_sales_per_day: Number(event.target.value) })}
              />
              <small className="muted">0.5 — хотя бы одна продажа раз в два дня</small>
            </label>

            <label className="field">
              <span>
                Максимум конкурентов
                <HelpTip text="Сколько лотов стоит рядом с вашей ценой. Чем больше конкурентов, тем дольше ждать покупателя." />
              </span>
              <input
                type="number"
                min={0}
                max={10000}
                value={form.max_competition}
                onChange={(event) => setForm({ ...form, max_competition: Number(event.target.value) })}
              />
              <small className="muted">15 — не больше 15 лотов по соседним ценам</small>
            </label>
          </div>

          <div className="form-section">
            <div className="form-section-title">
              Предметы
              <span className="muted small">
                отметьте галочками те, к которым применяется фильтр
              </span>
            </div>
            <FilterItemPicker
              selected={form.item_ids}
              onChange={(ids) => setForm({ ...form, item_ids: ids })}
              disabled={busy}
            />
          </div>

          <div className="form-actions">
            <button type="button" onClick={() => void submit()} disabled={busy}>
              Сохранить фильтр
            </button>
            <button type="button" className="ghost" onClick={() => setForm({ ...emptyForm })} disabled={busy}>
              Сбросить
            </button>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Уведомления</h2>
            <div className="panel-tools">
              <StatusDot connected={wsConnected} label="WebSocket" />
              <span className="muted">непрочитанных: {unread}</span>
              <button type="button" className="ghost small" onClick={() => void readAll()}>
                Прочитать все
              </button>
            </div>
          </div>

          <ul className="alert-feed">
            {alerts.map((alert) => (
              <li key={alert.id} className={alert.is_read ? "alert-read" : "alert-unread"}>
                <div className="alert-head">
                  <span className="alert-title">
                    <ItemIcon url={alert.icon_url} title={alert.title} size={22} />
                    <Link to={`/items/${alert.item_id}`}>{alert.title}</Link>
                  </span>
                  <span className="margin hot">{formatPercent(alert.margin_pct)}</span>
                </div>
                <div className="muted small">
                  выкупить за {formatMoney(alert.buy_price)} ₽ → продать за {formatMoney(alert.sell_price)} ₽ ·{" "}
                  {formatTime(alert.created_at)}
                  {alert.filter_name ? ` · фильтр «${alert.filter_name}»` : ""}
                </div>
                {!alert.is_read ? (
                  <button type="button" className="ghost small" onClick={() => void markRead(alert.id)}>
                    Прочитано
                  </button>
                ) : null}
              </li>
            ))}
            {alerts.length === 0 ? (
              <li className="muted">
                Пока тихо. Как только лот подойдёт под фильтр, уведомление появится здесь — без перезагрузки
                страницы.
              </li>
            ) : null}
          </ul>
        </section>
      </div>

      <section className="panel">
        <div className="panel-head">
          <h2>Мои фильтры</h2>
          <span className="muted">{filters.length} правил</span>
        </div>
        <ul className="filter-list">
          {filters.map((rule) => (
            <li key={rule.id}>
              <div>
                <strong>{rule.name}</strong>
                <div className="muted small">
                  маржа ≥ {rule.min_margin_pct}% · продаж ≥ {rule.min_sales_per_day}/сутки · конкурентов ≤{" "}
                  {rule.max_competition}
                </div>
                <div className="muted small">Предметы: {describeItems(rule)}</div>
              </div>
              <button type="button" className="ghost small" onClick={() => void remove(rule.id)} disabled={busy}>
                Удалить
              </button>
            </li>
          ))}
          {filters.length === 0 ? <li className="muted">Фильтров пока нет — создайте первый выше.</li> : null}
        </ul>
      </section>
    </Layout>
  );
}
