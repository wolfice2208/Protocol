import { ApolloClient, ApolloProvider, InMemoryCache, gql, useQuery } from "@apollo/client";
import { GRAPHQL_URL, formatMoney, formatPercent, formatTime } from "../api";
import { Layout, Stat, VerdictBadge } from "../components";
import type { Verdict } from "../types";

const client = new ApolloClient({ uri: GRAPHQL_URL, cache: new InMemoryCache() });

interface MarketData {
  marketStats: {
    itemsTracked: number;
    dealsTotal: number;
    avgMarginPct: number;
    bestMarginPct: number;
    scansTotal: number;
    lastScanAt: string | null;
    dataSource: string;
  };
  deals: Array<{
    itemId: string;
    title: string;
    marginPct: number;
    buyPrice: number;
    sellTarget: number;
    salesPerDay: number;
    competition: number;
    verdict: Verdict;
  }>;
}

const MARKET_QUERY = gql`
  query MarketOverview($minMargin: Float!) {
    marketStats {
      itemsTracked
      dealsTotal
      avgMarginPct
      bestMarginPct
      scansTotal
      lastScanAt
      dataSource
    }
    deals(minMarginPct: $minMargin, limit: 8) {
      itemId
      title
      marginPct
      buyPrice
      sellTarget
      salesPerDay
      competition
      verdict
    }
  }
`;

function AnalyticsInner() {
  const { data, loading, error, refetch } = useQuery<MarketData>(MARKET_QUERY, {
    variables: { minMargin: 10 },
    errorPolicy: "all",
    fetchPolicy: "network-only",
  });

  return (
    <Layout>
      <section className="panel">
        <div className="panel-head">
          <h2>Аналитика (GraphQL)</h2>
          <span className="muted">Strawberry на бэкенде, Apollo Client на фронтенде</span>
        </div>

        {error ? (
          <div className="error">
            GraphQL недоступен: {error.message}. Проверьте <code>ENABLE_GRAPHQL=true</code> и
            <code> strawberry-graphql</code> в окружении бэкенда. Остальные экраны работают через REST.
          </div>
        ) : null}

        {loading && !data ? <div className="muted">Загрузка…</div> : null}

        {data?.marketStats ? (
          <div className="stats-row">
            <Stat label="Источник данных" value={data.marketStats.dataSource} hint={`обходов: ${data.marketStats.scansTotal}`} />
            <Stat label="Предметов" value={data.marketStats.itemsTracked} />
            <Stat label="Средняя маржа" value={formatPercent(data.marketStats.avgMarginPct)} />
            <Stat
              label="Лучшая маржа"
              value={formatPercent(data.marketStats.bestMarginPct)}
              hint={`обновлено ${formatTime(data.marketStats.lastScanAt)}`}
            />
          </div>
        ) : null}

        {data?.deals?.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Предмет</th>
                  <th>Купить</th>
                  <th>Продать</th>
                  <th>Маржа</th>
                  <th>Продаж/сутки</th>
                  <th>Конкуренты</th>
                  <th>Вердикт</th>
                </tr>
              </thead>
              <tbody>
                {data.deals.map((deal) => (
                  <tr key={deal.itemId}>
                    <td>
                      {deal.title}
                      <div className="muted small">{deal.itemId}</div>
                    </td>
                    <td className="num">{formatMoney(deal.buyPrice)}</td>
                    <td className="num">{formatMoney(deal.sellTarget)}</td>
                    <td className="num margin">{formatPercent(deal.marginPct)}</td>
                    <td className="num">{deal.salesPerDay.toFixed(1)}</td>
                    <td className="num">{deal.competition}</td>
                    <td>
                      <VerdictBadge verdict={deal.verdict} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        <div className="panel-tools">
          <button type="button" className="ghost" onClick={() => void refetch()}>
            Перезапросить
          </button>
        </div>

        <ul className="formula">
          <li>
            Один запрос вместо трёх REST-вызовов: сводка рынка и топ-лоты приходят вместе, а набор полей задаёт
            клиент.
          </li>
          <li>
            Apollo кэширует ответы и нормализует сущности; при переходе между экранами данные не запрашиваются
            повторно.
          </li>
          <li>
            Живые обновления здесь не дублируются: поток изменений идёт по SSE на экране ленты, GraphQL — слой
            «срезов» и сводок.
          </li>
        </ul>
      </section>
    </Layout>
  );
}

export default function AnalyticsPage() {
  return (
    <ApolloProvider client={client}>
      <AnalyticsInner />
    </ApolloProvider>
  );
}
