import { useEffect, useMemo, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { Activity, CircleDollarSign, RotateCcw, Target } from "lucide-react";
import {
  Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis
} from "recharts";
import { api } from "../api";
import { EmptyState, ErrorState, LoadingState, MetricCard, PageTitle, Panel } from "../components/Shared";
import { formatMoney } from "../utils/format";

const colors = ["#f5f5f5", "#cfcfcf", "#a3a3a3", "#777777", "#e5e5e5", "#555555"];
const axis = { fill: "#a3a3a3", fontSize: 11 };

function NoChartData() {
  return <div className="chart-empty">No records available for the selected dataset.</div>;
}

export default function Analytics() {
  const { refreshKey } = useOutletContext();
  const [metrics, setMetrics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const loadingTimer = window.setTimeout(() => {
      setLoading(true);
      setError("");
    }, 0);
    api.metrics({ signal: controller.signal })
      .then(setMetrics)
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
  const statusData = useMemo(() => summary ? [
    { name: "Successful", value: summary.successfulTransactions || 0 },
    { name: "Failed", value: summary.failedTransactions || 0 },
    { name: "Abandoned", value: summary.abandonedTransactions || 0 },
    { name: "Recovered", value: summary.recoveredTransactions || 0 }
  ].filter((item) => item.value > 0) : [], [summary]);
  const failureData = Object.entries(metrics?.byFailureReason || {}).map(([name, row]) => ({
    reason: name.replaceAll("_", " "),
    failed: Math.max(0, row.count - row.recoveredCount),
    recovered: row.recoveredCount,
    exposure: row.totalAmount
  }));
  const methodData = Object.entries(metrics?.byPaymentMethod || {}).map(([name, row]) => ({
    method: name,
    transactions: row.total,
    success: row.success,
    recovered: row.recovered,
    exposure: row.totalAmount
  }));
  const segmentData = Object.entries(metrics?.byCustomerSegment || {}).map(([name, row]) => ({
    segment: name,
    transactions: row.total,
    success: row.success,
    recovered: row.recovered,
    amount: row.totalAmount
  }));

  return (
    <>
      <PageTitle eyebrow="PERFORMANCE & INSIGHTS" title="Analytics" description="Understand payment outcomes, recovery efficiency, and revenue exposure from recorded backend data." actions={<span className="simulation-pill"><Activity size={14} /> HISTORICAL AGGREGATES</span>} />
      {error && <ErrorState error={error} />}
      {loading && !metrics ? <LoadingState label="Loading analytics" /> : metrics && (
        <>
          <div className="metric-grid analytics-kpis">
            <MetricCard label="Total transaction value" value={formatMoney(summary.totalRevenue)} note={`${summary.totalTransactions} recorded transactions`} icon={CircleDollarSign} tone="cyan" />
            <MetricCard label="Revenue at risk" value={formatMoney(summary.revenueAtRisk)} note="Currently failed or abandoned payments" icon={Target} tone="amber" />
            <MetricCard label="Recovered revenue" value={formatMoney(summary.recoveredRevenue)} note={`${summary.recoveredTransactions} simulated recoveries`} icon={RotateCcw} tone="green" />
            <MetricCard label="Recovery rate" value={`${summary.recoveryRate}%`} note="Recovered ÷ full eligible failure cohort" icon={Activity} tone="violet" />
          </div>
          <div className="analytics-grid">
            <Panel title="Payment outcomes" subtitle="Transaction count by final payment status">
              {statusData.length ? <div className="analytics-donut-wrap"><ResponsiveContainer width="100%" height={280}><PieChart><Pie data={statusData} dataKey="value" nameKey="name" innerRadius={75} outerRadius={112} paddingAngle={3} stroke="none">{statusData.map((item, index) => <Cell key={item.name} fill={colors[index % colors.length]} />)}</Pie><Tooltip contentStyle={{ background: "#181818", border: "1px solid #303030", borderRadius: 8 }} /></PieChart></ResponsiveContainer><div className="analytics-legend">{statusData.map((item, index) => <div key={item.name}><i style={{ background: colors[index % colors.length] }} />{item.name}<strong>{item.value}</strong></div>)}</div></div> : <NoChartData />}
            </Panel>
            <Panel title="Failure & recovery outcomes" subtitle="Full failure cohorts include their recovered outcomes">
              {failureData.length ? <ResponsiveContainer width="100%" height={280}><BarChart data={failureData} margin={{ left: -20, right: 12, bottom: 40 }}><CartesianGrid stroke="#303030" strokeDasharray="3 5" vertical={false} /><XAxis dataKey="reason" tick={axis} axisLine={false} tickLine={false} angle={-15} textAnchor="end" interval={0} height={70} /><YAxis tick={axis} axisLine={false} tickLine={false} allowDecimals={false} /><Tooltip contentStyle={{ background: "#181818", border: "1px solid #303030", borderRadius: 8 }} /><Legend /><Bar dataKey="failed" name="Still failed / abandoned" fill="#777777" radius={[4, 4, 0, 0]} /><Bar dataKey="recovered" name="Recovered" fill="#f5f5f5" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer> : <NoChartData />}
            </Panel>
            <Panel title="Payment method performance" subtitle="Recorded volume, success count, and recovered count" className="wide-chart">
              {methodData.length ? <ResponsiveContainer width="100%" height={300}><ComposedChart data={methodData} margin={{ left: -20, right: 18, bottom: 10 }}><CartesianGrid stroke="#303030" strokeDasharray="3 5" vertical={false} /><XAxis dataKey="method" tick={axis} axisLine={false} tickLine={false} /><YAxis tick={axis} axisLine={false} tickLine={false} allowDecimals={false} /><Tooltip contentStyle={{ background: "#181818", border: "1px solid #303030", borderRadius: 8 }} /><Legend /><Bar dataKey="transactions" name="Transactions" fill="#a3a3a3" radius={[4, 4, 0, 0]} /><Bar dataKey="success" name="Successful" fill="#d4d4d4" radius={[4, 4, 0, 0]} /><Bar dataKey="recovered" name="Recovered" fill="#f5f5f5" radius={[4, 4, 0, 0]} /></ComposedChart></ResponsiveContainer> : <NoChartData />}
            </Panel>
            <Panel title="Customer segment performance" subtitle="Actual customer segments with transaction outcomes" className="wide-chart">
              {segmentData.length ? <ResponsiveContainer width="100%" height={300}><BarChart data={segmentData} margin={{ left: -20, right: 18, bottom: 10 }}><CartesianGrid stroke="#303030" strokeDasharray="3 5" vertical={false} /><XAxis dataKey="segment" tick={axis} axisLine={false} tickLine={false} /><YAxis tick={axis} axisLine={false} tickLine={false} allowDecimals={false} /><Tooltip formatter={(value, name) => name === "Transaction value" ? formatMoney(value) : value} contentStyle={{ background: "#181818", border: "1px solid #303030", borderRadius: 8 }} /><Legend /><Bar dataKey="transactions" name="Transactions" fill="#a3a3a3" radius={[4, 4, 0, 0]} /><Bar dataKey="recovered" name="Recovered" fill="#d4d4d4" radius={[4, 4, 0, 0]} /><Bar dataKey="amount" name="Transaction value" fill="#f5f5f5" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer> : <NoChartData />}
            </Panel>
          </div>
          {metrics.definitions && <div className="metric-definitions"><strong>Metric definitions</strong><span>{metrics.definitions.overallSuccessRate}</span><span>{metrics.definitions.recoveryRate}</span><span>{metrics.definitions.revenueAtRisk}</span><small>No time-series history is available; charts summarize stored records only.</small></div>}
        </>
      )}
      {!loading && metrics?.summary?.totalTransactions === 0 && <EmptyState title="No analytics data yet" description="Dashboard metrics will populate from payments recorded by the backend." />}
    </>
  );
}
