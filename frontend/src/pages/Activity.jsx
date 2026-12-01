import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { Activity as ActivityIcon, Search } from "lucide-react";
import { api } from "../api";
import { DataTable, EmptyState, ErrorState, LoadingState, PageTitle, Pagination, StatusBadge, TransactionLink } from "../components/Shared";
import { formatDate } from "../utils/format";

export default function Activity() {
  const { refreshKey } = useOutletContext();
  const [result, setResult] = useState({ data: [], pagination: null });
  const [eventType, setEventType] = useState("");
  const [agent, setAgent] = useState("");
  const [transactionId, setTransactionId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError("");
      api.activity({ page, limit: 25, eventType, agent, transactionId, from, to }, { signal: controller.signal })
        .then(setResult)
        .catch((requestError) => {
          if (requestError.message !== "Request cancelled") setError(requestError.message);
        })
        .finally(() => setLoading(false));
    }, transactionId ? 220 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [page, eventType, agent, transactionId, from, to, refreshKey]);

  function filter(setter) {
    return (event) => {
      setter(event.target.value);
      setPage(1);
    };
  }

  return (
    <>
      <PageTitle eyebrow="GOVERNANCE & TRACEABILITY" title="Activity log" description="A chronological audit trail explaining decisions and simulated payment recovery actions." actions={<span className="count-chip"><ActivityIcon size={15} /><strong>{result.pagination?.total ?? "—"}</strong> events</span>} />
      <div className="toolbar-panel activity-filters">
        <label className="search-field"><Search size={16} /><input value={transactionId} onChange={filter(setTransactionId)} placeholder="Filter transaction ID" aria-label="Filter by transaction ID" /></label>
        <label className="select-field"><select value={eventType} onChange={filter(setEventType)} aria-label="Filter by event type"><option value="">All event types</option><option value="RECOVERY_STARTED">Recovery started</option><option value="DIAGNOSIS">Diagnosis</option><option value="STRATEGY_SELECTED">Strategy selected</option><option value="POLICY_CHECK">Policy check</option><option value="RECOVERY_ACTION">Recovery action</option><option value="RECOVERY_OUTCOME">Recovery outcome</option><option value="PAYMENT_SIMULATED">Payment simulated</option><option value="BASELINE_BATCH_RECOVERY">Batch baseline recovery</option></select></label>
        <label className="select-field"><select value={agent} onChange={filter(setAgent)} aria-label="Filter by agent"><option value="">All agents</option><option value="WORKFLOW">Workflow</option><option value="AI">AI</option><option value="BASELINE">Baseline</option><option value="POLICY_ENGINE">Policy engine</option><option value="BATCH_PROCESSOR">Batch processor</option><option value="SIMULATOR">Simulator</option></select></label>
        <label className="date-filter"><span>From</span><input type="date" value={from} onChange={filter(setFrom)} aria-label="From date" /></label>
        <label className="date-filter"><span>To</span><input type="date" value={to} onChange={filter(setTo)} aria-label="To date" /></label>
      </div>
      <section className="panel activity-panel">
        <div className="panel-heading"><div><h2>Audit events</h2><p>Events are ordered newest first and linked to their source transaction.</p></div><span className="result-count">{result.data.length} shown</span></div>
        {error && <ErrorState error={error} />}
        {loading && result.data.length === 0 ? <LoadingState label="Loading audit events" /> : (
          <DataTable rows={result.data} empty={<EmptyState title="No audit events found" description="Activity appears after a payment is simulated, diagnosed, or processed by the recovery workflow." />} columns={[
            { key: "timestamp", label: "Timestamp", render: (row) => <div className="table-main"><strong>{formatDate(row.timestamp, { timeStyle: "short" })}</strong><small>{formatDate(row.timestamp)}</small></div> },
            { key: "payment", label: "Transaction", render: (row) => row.payment?.transactionId ? <TransactionLink id={row.payment.transactionId} /> : "—" },
            { key: "eventType", label: "Event", render: (row) => <span className="event-type">{row.eventType?.replaceAll("_", " ")}</span> },
            { key: "description", label: "Description", render: (row) => <span className="event-description">{row.description || row.reason || "No description recorded"}</span> },
            { key: "agent", label: "Agent", render: (row) => <span className="agent-chip">{row.agent || "SYSTEM"}</span> },
            { key: "result", label: "Result", render: (row) => row.result ? <StatusBadge value={row.result} /> : <span className="muted">—</span> }
          ]} />
        )}
        {result.pagination && <Pagination page={page} pages={result.pagination.pages} onChange={setPage} />}
      </section>
    </>
  );
}
