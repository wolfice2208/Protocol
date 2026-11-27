import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, formatAge, formatMoney, formatPercent, formatTime } from "../api";
import { HelpTip, ItemIcon, Layout, MarginExplainer, PriceChart, Stat, VerdictBadge } from "../components";
import { useServerEvents } from "../hooks";
import type { CatalogItem, Deal, ItemDetail } from "../types";

export default function ItemPage() {
  const { itemId = "" } = useParams();
  const [detail, setDetail] = useState<ItemDetail | null>(null);
  const [catalogItem, setCatalogItem] = useState<CatalogItem | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setDetail(await api.item(itemId));
      setError("");
    } catch (cause) {
      setError(String(cause));
    }
  }, [itemId]);

  useEffect(() => {
    void load();
    void api
      .catalogByIds([itemId])
      .then((rows) => setCatalogItem(rows[0] ?? null))
      .catch(() => setCatalogItem(null));
  }, [itemId, load]);

  useServerEvents((type, data) => {
    if (type !== "deal") return;
    const deal = data as Deal;
    if (deal.item_id !== itemId) return;
    setDetail((prev) => (prev ? { ...prev, quote: deal.quote, updated_at: deal.updated_at } : prev));
    void load();
  });

  const refresh = async () => {
    setBusy(true);
    try {
      await api.refreshItem(itemId);
      window.setTimeout(() => void load(), 1500);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  const quote = detail?.quote ?? null;
  const stale = detail?.updated_at
    ? Math.max(0, (Date.now() - new Date(detail.updated_at).getTime()) / 1000)
    : null;
  const title = catalogItem?.title || detail?.item.title || itemId;
  const iconUrl = catalogItem?.icon_url || detail?.item.icon_url || "";

  return (
    <Layout>
      <div className="page-head">
        <div className="page-title">
          <Link to="/" className="back">
            ← к ленте сделок
          </Link>
          <h1>
            <ItemIcon url={iconUrl} title={title} size={36} />
            {title}
          </h1>
          <div className="muted small">
            {catalogItem ? `${catalogItem.group} · ${catalogItem.subgroup}` : detail?.item.category || "категория не определена"}{" "}
            · ID: {itemId} · обновлено {formatAge(stale)} назад
          </div>
        </div>
        <div className="page-actions">
          {quote ? <VerdictBadge verdict={quote.verdict} /> : null}
          <button type="button" className="ghost" onClick={() => void refresh()} disabled={busy}>
            Обновить данные
          </button>
        </div>
      </div>

      {error ? <div className="error">{error}</div> : null}

      {quote ? (
        <>
          <section className="quote-grid">
            <Stat
              label="Купить за"
              value={`${formatMoney(quote.buy_price)} ₽`}
              hint={quote.quality_label ? `качество лота: ${quote.quality_label}` : "лучшая цена за единицу"}
              help="Самый дешёвый активный лот: столько нужно заплатить за одну единицу товара."
            />
            <Stat
              label="Продать за"
              value={`${formatMoney(quote.sell_target)} ₽`}
              hint="типичная цена проданных лотов"
              help="75-й перцентиль цен уже проданных лотов за неделю. Ориентир, за сколько выставлять свой лот."
            />
            <Stat
              label="Останется после комиссии"
              value={`${formatMoney(quote.net_sell)} ₽`}
              hint={`комиссия аукциона ${(quote.fee_pct * 100).toFixed(1)}%`}
              help="Сколько денег вы получите с продажи после вычета комиссии."
            />
            <Stat
              label="Маржа"
              value={formatPercent(quote.margin_pct)}
              hint={`${formatMoney(quote.margin_abs)} ₽ прибыли с единицы`}
              help="Прибыль в процентах от суммы покупки. 20% = вложил 1000 ₽, заработал 200 ₽."
            />
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2>История цены</h2>
              <span className="muted small">каждая точка — один обход аукциона</span>
            </div>
            <PriceChart points={detail?.history ?? []} />
          </section>

          <div className="two-columns">
            <section className="panel">
              <div className="panel-head">
                <h2>Активные лоты</h2>
                <span className="muted small">сначала самые дешёвые</span>
              </div>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Лот</th>
                      <th className="num">Количество</th>
                      <th className="num">Цена лота</th>
                      <th className="num">
                        За единицу
                        <HelpTip text="Лоты продаются стаками: 5 штук за 500 ₽ — это 100 ₽ за единицу. Сравнивать нужно именно цену за единицу." />
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(detail?.lots ?? []).slice(0, 12).map((lot) => (
                      <tr key={lot.lot_id}>
                        <td className="muted small">{lot.lot_id}</td>
                        <td className="num">{lot.amount}</td>
                        <td className="num">{formatMoney(lot.total_price)} ₽</td>
                        <td className="num">{formatMoney(lot.unit_price)} ₽</td>
                      </tr>
                    ))}
                    {(detail?.lots ?? []).length === 0 ? (
                      <tr>
                        <td colSpan={4} className="empty">
                          Лоты ещё не загружены — нажмите «Обновить данные».
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="panel">
              <div className="panel-head">
                <h2>Почему такой вердикт</h2>
              </div>
              <ul className="formula">
                <li>
                  Цена продажи берётся по <strong>проданным</strong> лотам, а не по выставленным: среди
                  выставленных много лотов с завышенной ценой, которые никто не купит.
                </li>
                <li>
                  Комиссия аукциона вычитается до расчёта маржи, поэтому процент в карточке — это уже чистая
                  прибыль.
                </li>
                <li>
                  Ликвидность: <strong>{quote.sales_per_day.toFixed(1)}</strong> единиц в сутки, конкурентов у
                  лучшей цены: <strong>{quote.competition}</strong>. Если продаж мало, даже большая маржа не
                  превратится в деньги.
                </li>
                <li className="muted small">
                  Медиана {formatMoney(quote.median_price)} ₽ · 25-й перцентиль {formatMoney(quote.p25_price)} ₽ ·
                  75-й перцентиль {formatMoney(quote.p75_price)} ₽ · активных лотов {quote.lots_count}
                </li>
                <li className="muted small">Данные обновлены: {formatTime(detail?.updated_at ?? null)}</li>
              </ul>
            </section>
          </div>

          <MarginExplainer feePct={quote.fee_pct} />
        </>
      ) : (
        <div className="panel empty">
          Данных по предмету пока нет. Нажмите «Обновить данные» — воркер подтянет лоты при следующем обходе.
          {detail ? <div className="muted small">Обновлено: {formatTime(detail.updated_at)}</div> : null}
        </div>
      )}
    </Layout>
  );
}
