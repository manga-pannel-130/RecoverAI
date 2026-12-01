import { useEffect, useMemo, useState } from "react";
import { useOutletContext, Link } from "react-router-dom";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  BadgeCheck,
  CircleAlert,
  CircleDollarSign,
  CreditCard,
  FlaskConical,
  Plus,
  Search
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import { api } from "../api";
import { DataTable, EmptyState, ErrorState, LoadingState, MetricCard, PageTitle, Panel, StatusBadge, TransactionLink } from "../components/Shared";
import { formatDate, formatMoney } from "../utils/format";

const COLORS = ["#f5f5f5", "#cfcfcf", "#a3a3a3", "#777777", "#e5e5e5", "#555555"];
const axisStyle = { fill: "#a3a3a3", fontSize: 11 };

function ChartEmpty({ label }) {
  return <div className="chart-empty">{label || "No records available for this chart"}</div>;
}

export default function Overview() {
  const { refreshKey } = useOutletContext();
  const [metrics, setMetrics] = useState(null);
  const [payments, setPayments] = useState([]);
  const [recoveries, setRecoveries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const loadingTimer = window.setTimeout(() => {
      setLoading(true);
      setError("");
    }, 0);
    Promise.all([
      api.metrics({ signal: controller.signal }),
      api.payments({ page: 1, limit: 6 }, { signal: controller.signal }),
      api.recoveries({ page: 1, limit: 5 }, { signal: controller.signal })
    ])
      .then(([metricData, paymentData, recoveryData]) => {
        setMetrics(metricData);
        setPayments(paymentData.data || []);
        setRecoveries(recoveryData.data || []);
      })
      .catch((requestError) => {
        if (requestError.message !== "Request cancelled") setError(requestError.message);
      })
      .finally(() => {
        window.clearTimeout(loadingTimer);
        setLoading(false);
      });
    return () => {
      window.clearTimeout(loadingTimer);
      controller.abort();
    };
  }, [refreshKey]);

  const summary = metrics?.summary;
  const statusData = useMemo(
    () =>
      summary
        ? [
            { name: "Successful", value: summary.successfulTransactions || 0 },
            { name: "Failed", value: summary.failedTransactions || 0 },
            { name: "Abandoned", value: summary.abandonedTransactions || 0 },
            { name: "Recovered", value: summary.recoveredTransactions || 0 }
          ].filter((item) => item.value > 0)
        : [],
    [summary]
  );
  const failureData = useMemo(
    () =>
      Object.entries(metrics?.byFailureReason || {})
        .map(([name, item]) => ({
          name: name.replaceAll("_", " "),
          recovered: item.recoveredCount || 0,
          open: Math.max(0, (item.count || 0) - (item.recoveredCount || 0))
        }))
        .slice(0, 6),
    [metrics]
  );
  const revenueData = summary
    ? [
        { name: "At risk", amount: summary.revenueAtRisk || 0 },
        { name: "Recovered", amount: summary.recoveredRevenue || 0 }
      ]
    : [];
  const methodData = Object.entries(metrics?.byPaymentMethod || {}).map(([name, item]) => ({
    name,
    total: item.total || 0,
    recovered: item.recovered || 0
  }));
  const metricCards = summary
    ? [
        { label: "Total transactions", value: summary.totalTransactions, note: "All recorded payment attempts", icon: CreditCard, tone: "cyan" },
        { label: "Successful", value: summary.successfulTransactions, note: `${summary.overallSuccessRate}% overall success`, icon: BadgeCheck, tone: "green" },
        { label: "Failed", value: summary.failedTransactions, note: "Unresolved failed attempts", icon: CircleAlert, tone: "red" },
        { label: "Recovered", value: summary.recoveredTransactions, note: `${summary.recoveryRate}% cohort recovery rate`, icon: Activity, tone: "violet" },
        { label: "Revenue at risk", value: formatMoney(summary.revenueAtRisk), note: "Currently failed or abandoned", icon: ArrowDownRight, tone: "amber" },
        { label: "Recovered revenue", value: formatMoney(summary.recoveredRevenue), note: "Recorded simulation outcomes", icon: ArrowUpRight, tone: "green" }
      ]
    : [];

  return (
    <>
      <PageTitle
        eyebrow="OPERATIONS OVERVIEW"
        title="Good day, operator"
        description="A clear view of payment health and simulated recovery performance."
        actions={<span className="updated-label"><span className="live-dot" />Live data · {metrics ? formatDate(metrics.timestamp, { timeStyle: "short" }) : "waiting"}</span>}
      />
      {error && <ErrorState error={error} />}
      {loading && !metrics ? (
        <LoadingState label="Loading dashboard" />
      ) : (
        <>
          <div className="quick-action-row">
            <span>QUICK ACTIONS</span>
            <Link to="/simulator" className="quick-action"><Plus size={14} /> Simulate payment</Link>
            <Link to="/payments" className="quick-action"><Search size={14} /> Investigate a payment</Link>
            <Link to="/recovery" className="quick-action"><FlaskConical size={14} /> Run recovery</Link>
            <Link to="/analytics" className="quick-action"><ArrowUpRight size={14} /> Open analytics</Link>
          </div>
          <div className="metric-grid">
            {metricCards.map((card) => <MetricCard key={card.label} {...card} />)}
            {summary && (
              <article className="metric-card rate-card">
                <div className="metric-top"><span>Recovery rate</span><span className="metric-icon"><FlaskConical size={17} /></span></div>
                <strong>{summary.recoveryRate}%</strong>
                <small>Recovered ÷ full eligible cohort</small>
              </article>
            )}
          </div>
          <div className="dashboard-grid">
            <Panel title="Payment outcomes" subtitle="Distribution across recorded transaction statuses" className="chart-panel">
              {statusData.length ? (
                <div className="donut-layout">
                  <div className="donut-chart">
                    <ResponsiveContainer width="100%" height={220}>
                      <PieChart>
                        <Pie data={statusData} dataKey="value" nameKey="name" innerRadius={66} outerRadius={90} paddingAngle={3} stroke="none">
                          {statusData.map((entry, index) => <Cell key={entry.name} fill={COLORS[index % COLORS.length]} />)}
                        </Pie>
                        <Tooltip contentStyle={{ background: "#181818", border: "1px solid #303030", borderRadius: 8 }} />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="donut-center"><strong>{summary?.totalTransactions || 0}</strong><small>transactions</small></div>
                  </div>
                  <div className="chart-legend">
                    {statusData.map((entry, index) => (
                      <div key={entry.name}><span className="legend-dot" style={{ backgroundColor: COLORS[index % COLORS.length] }} /><span>{entry.name}</span><strong>{entry.value}</strong></div>
                    ))}
                  </div>
                </div>
              ) : <ChartEmpty />}
            </Panel>
            <Panel title="Revenue position" subtitle="Current exposure compared with recovered value" className="chart-panel">
              {(summary?.revenueAtRisk || summary?.recoveredRevenue) ? (
                <ResponsiveContainer width="100%" height={230}>
                  <BarChart data={revenueData} margin={{ top: 20, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke="#303030" strokeDasharray="3 5" vertical={false} />
                    <XAxis dataKey="name" tick={axisStyle} axisLine={false} tickLine={false} />
                    <YAxis tick={axisStyle} axisLine={false} tickLine={false} tickFormatter={(value) => `$${value}`} width={58} />
                    <Tooltip formatter={(value) => formatMoney(value)} contentStyle={{ background: "#181818", border: "1px solid #303030", borderRadius: 8 }} />
                    <Bar dataKey="amount" name="Revenue" radius={[4, 4, 0, 0]}>
                      {revenueData.map((item, index) => <Cell key={item.name} fill={index === 0 ? "#a3a3a3" : "#f5f5f5"} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              ) : <ChartEmpty />}
              <div className="chart-footnote"><span><i className="legend-dot teal" />Revenue at risk</span><span><i className="legend-dot green" />Recovered revenue</span></div>
            </Panel>
            <Panel title="Failure reasons" subtitle="Open and recovered outcomes by failure type" className="chart-panel">
              {failureData.length ? (
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart data={failureData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                    <CartesianGrid stroke="#303030" strokeDasharray="3 5" vertical={false} />
                    <XAxis dataKey="name" tick={axisStyle} axisLine={false} tickLine={false} interval={0} angle={-12} textAnchor="end" height={56} />
                    <YAxis tick={axisStyle} axisLine={false} tickLine={false} allowDecimals={false} />
                    <Tooltip contentStyle={{ background: "#181818", border: "1px solid #303030", borderRadius: 8 }} />
                    <Bar dataKey="open" name="Open" stackId="a" fill="#777777" radius={[0, 0, 0, 0]} />
                    <Bar dataKey="recovered" name="Recovered" stackId="a" fill="#f5f5f5" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : <ChartEmpty />}
            </Panel>
            <Panel title="Payment methods" subtitle="Volume and recovered transaction counts" className="chart-panel">
              {methodData.length ? (
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart data={methodData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                    <CartesianGrid stroke="#303030" strokeDasharray="3 5" vertical={false} />
                    <XAxis dataKey="name" tick={axisStyle} axisLine={false} tickLine={false} />
                    <YAxis tick={axisStyle} axisLine={false} tickLine={false} allowDecimals={false} />
                    <Tooltip contentStyle={{ background: "#181818", border: "1px solid #303030", borderRadius: 8 }} />
                    <Bar dataKey="total" name="Transactions" fill="#a3a3a3" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="recovered" name="Recovered" fill="#f5f5f5" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : <ChartEmpty />}
            </Panel>
          </div>
          <div className="dashboard-bottom">
            <Panel title="Recent payments" subtitle="Latest transactions from the backend" action={<Link className="subtle-link" to="/payments">All payments <ArrowUpRight size={14} /></Link>}>
              <DataTable
                rows={payments}
                empty={<EmptyState title="No payments yet" description="Simulate a payment to create the first transaction record." action={<Link to="/simulator" className="button button-secondary"><Plus size={14} /> Simulate payment</Link>} />}
                columns={[
                  { key: "transactionId", label: "Transaction", render: (row) => <TransactionLink id={row.transactionId} /> },
                  { key: "customer", label: "Customer", render: (row) => row.customer?.name || row.customer?.customerId || "Unassigned" },
                  { key: "amount", label: "Amount", className: "numeric-cell", render: (row) => formatMoney(row.amount) },
                  { key: "status", label: "Status", render: (row) => <StatusBadge value={row.status} /> },
                  { key: "createdAt", label: "Created", render: (row) => formatDate(row.createdAt) }
                ]}
              />
            </Panel>
            <Panel title="Recovery activity" subtitle="Most recent recorded operations" action={<Link className="subtle-link" to="/activity">View activity <ArrowUpRight size={14} /></Link>}>
              {recoveries.length ? (
                <div className="activity-list">
                  {recoveries.map((item) => (
                    <div className="activity-item" key={item.id}>
                      <div className={`activity-icon ${item.status === "SUCCESS" ? "success" : ""}`}><FlaskConical size={15} /></div>
                      <div className="activity-copy"><strong>{item.recommendedAction?.replaceAll("_", " ") || "Recovery decision"}</strong><span>{item.payment?.transactionId || "Transaction"} · {formatDate(item.createdAt)}</span></div>
                      <StatusBadge value={item.status} />
                    </div>
                  ))}
                </div>
              ) : <EmptyState title="No recovery activity" description="Recovery results will appear here after a workflow is run." />}
            </Panel>
          </div>
          {metrics?.definitions && <p className="disclaimer-line"><CircleDollarSign size={14} /> All payment outcomes and recovery values are simulated. Recovery rate includes recovered payments in its denominator.</p>}
        </>
      )}
    </>
  );
}
