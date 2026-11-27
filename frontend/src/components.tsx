import { useState } from "react";
import { NavLink } from "react-router-dom";
import type { ReactNode } from "react";
import type { PricePoint, Verdict } from "./types";
import { formatMoney } from "./api";

export function Layout({ children }: { children: ReactNode }) {
  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            {">_"}
          </span>
          <div>
            <div className="brand-title">
              ПРОТОКОЛ
              <span className="cursor" aria-hidden="true" />
            </div>
            <div className="brand-subtitle">аукцион stalzone // мониторинг</div>
          </div>
        </div>
        <nav className="nav">
          <NavLink to="/" end>
            Лента сделок
          </NavLink>
          <NavLink to="/items">Предметы</NavLink>
          <NavLink to="/alerts">Фильтры и алерты</NavLink>
          <NavLink to="/analytics">Аналитика</NavLink>
        </nav>
      </header>
      <main className="content">{children}</main>
      <footer className="footer">
        ПРОТОКОЛ v1.1 · данные — официальный API STALZONE (EXBO) · только чтение: ставки и покупки не совершаются
      </footer>
    </div>
  );
}

export function Stat({
  label,
  value,
  hint,
  help,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  help?: string;
}) {
  return (
    <div className="stat">
      <div className="stat-label">
        {label}
        {help ? <HelpTip text={help} /> : null}
      </div>
      <div className="stat-value">{value}</div>
      {hint ? <div className="stat-hint">{hint}</div> : null}
    </div>
  );
}

export function HelpTip({ text }: { text: string }) {
  return (
    <span className="help" title={text} aria-label={text}>
      ?
    </span>
  );
}

export function ItemIcon({ url, title, size = 28 }: { url?: string; title: string; size?: number }) {
  const [failed, setFailed] = useState(false);

  if (!url || failed) {
    return (
      <span
        className="item-icon item-icon-fallback"
        style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}
        aria-hidden="true"
      >
        {title.slice(0, 1).toUpperCase()}
      </span>
    );
  }

  return (
    <img
      className="item-icon"
      src={url}
      alt=""
      loading="lazy"
      width={size}
      height={size}
      style={{ width: size, height: size }}
      onError={() => setFailed(true)}
    />
  );
}

export function VerdictBadge({ verdict }: { verdict: Verdict }) {
  const label = verdict === "buy" ? "выкупать" : verdict === "watch" ? "наблюдать" : "пропустить";
  return <span className={`badge badge-${verdict}`}>{label}</span>;
}

/**
 * Качество снаряжения (ранг) или редкость артефакта.
 * Цвет — по ступени: серый → зелёный → синий → фиолетовый → золотой.
 */
export function TierBadge({
  label,
  value,
  kind,
  estimated,
}: {
  label: string;
  value: number;
  kind: string;
  estimated?: boolean;
}) {
  if (!label) {
    return <span className="muted small">—</span>;
  }
  const title =
    kind === "rarity"
      ? "Редкость артефакта (оценка по рыночной цене)"
      : "Качество снаряжения: ранг предмета";
  return (
    <span className={`tier tier-${value}`} title={title}>
      {label}
      {estimated ? " ≈" : ""}
    </span>
  );
}

export function StatusDot({ connected, label }: { connected: boolean; label: string }) {
  return (
    <span className={`status ${connected ? "status-on" : "status-off"}`}>
      <span className="dot" />
      {label}: {connected ? "онлайн" : "нет связи"}
    </span>
  );
}

/** Пояснение про маржу: простая формула, пример и «почему не всё так просто». */
export function MarginExplainer({ feePct }: { feePct?: number }) {
  const fee = feePct ?? 0.05;
  const exampleBuy = 10_000;
  const exampleSell = 12_000;
  const commission = exampleSell * fee;
  const net = exampleSell - commission;
  const margin = ((net - exampleBuy) / exampleBuy) * 100;

  return (
    <details className="glossary">
      <summary>
        Что такое маржа и как читать таблицу <span className="glossary-arrow">▾</span>
      </summary>
      <div className="glossary-body">
        <p>
          <strong>Маржа</strong> — сколько вы заработаете на одной единице товара, если купите его по лучшей цене
          и продадите по текущей рыночной. Считается в процентах от суммы покупки: маржа 20% значит «вложил
          1000 — получил 1200». Комиссия аукциона вычитается заранее, поэтому «20%» в таблице — это уже
          прибыль, а не грязный оборот.
        </p>
        <div className="example">
          <div>
            Пример: купили за <strong>{formatMoney(exampleBuy)} ₽</strong>, продали за{" "}
            <strong>{formatMoney(exampleSell)} ₽</strong>.
          </div>
          <div>
            Комиссия аукциона {(fee * 100).toFixed(0)}% = {formatMoney(commission)} ₽ → на руки{" "}
            <strong>{formatMoney(net)} ₽</strong>.
          </div>
          <div>
            Маржа = ({formatMoney(net)} − {formatMoney(exampleBuy)}) / {formatMoney(exampleBuy)} × 100 ={" "}
            <strong className="margin">{margin.toFixed(1)}%</strong>
          </div>
        </div>
        <ul>
          <li>
            <strong>Цена выкупа</strong> — самый дешёвый лот прямо сейчас. Это то, за сколько предмет реально
            можно забрать.
          </li>
          <li>
            <strong>Цель продажи</strong> — типичная цена <em>проданных</em> лотов (75-й перцентиль), а не
            выставленных: среди выставленных много «мёртвых» с завышенной ценой.
          </li>
          <li>
            <strong>Продаж в сутки</strong> — сколько единиц товара реально уходит за день. Низкая
            ликвидность — главная причина, почему высокая маржа не превращается в деньги.
          </li>
          <li>
            <strong>Конкуренты</strong> — сколько лотов стоит рядом с вашей ценой. Чем их больше, тем дольше
            ждать покупателя.
          </li>
        </ul>
        <p className="muted small">
          Вердикт «выкупать» ставится, когда маржа и ликвидность проходят пороги вашего фильтра, а конкурентов
          не слишком много.
        </p>
      </div>
    </details>
  );
}

const CHART_WIDTH = 760;
const CHART_HEIGHT = 240;
const PADDING = 16;

export function PriceChart({ points }: { points: PricePoint[] }) {
  if (points.length < 2) {
    return (
      <div className="chart-empty">
        Здесь будет график цены. Он наполняется по мере обхода аукциона — первые точки появляются примерно
        через полминуты.
      </div>
    );
  }

  const values = points.flatMap((point) => [point.buy_price, point.sell_target]);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;

  const x = (index: number) => PADDING + (index / (points.length - 1)) * (CHART_WIDTH - PADDING * 2);
  const y = (value: number) =>
    CHART_HEIGHT - PADDING - ((value - min) / span) * (CHART_HEIGHT - PADDING * 2);

  const line = (key: "buy_price" | "sell_target") =>
    points
      .map((point, index) => `${index === 0 ? "M" : "L"}${x(index).toFixed(1)},${y(point[key]).toFixed(1)}`)
      .join(" ");

  const area = `${line("sell_target")} L${x(points.length - 1).toFixed(1)},${(CHART_HEIGHT - PADDING).toFixed(
    1,
  )} L${PADDING},${(CHART_HEIGHT - PADDING).toFixed(1)} Z`;

  return (
    <div className="chart">
      <svg viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`} role="img" aria-label="История цены предмета">
        {[0.25, 0.5, 0.75].map((ratio) => (
          <line
            key={ratio}
            x1={PADDING}
            x2={CHART_WIDTH - PADDING}
            y1={PADDING + ratio * (CHART_HEIGHT - PADDING * 2)}
            y2={PADDING + ratio * (CHART_HEIGHT - PADDING * 2)}
            className="chart-grid"
          />
        ))}
        <path d={area} className="chart-area" />
        <path d={line("sell_target")} className="chart-line chart-line-sell" />
        <path d={line("buy_price")} className="chart-line chart-line-buy" />
      </svg>
      <div className="chart-legend">
        <span className="legend legend-sell">цена продажи</span>
        <span className="legend legend-buy">цена выкупа</span>
        <span className="legend-range">
          {formatMoney(min)} — {formatMoney(max)} ₽
        </span>
      </div>
    </div>
  );
}
