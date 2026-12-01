import { useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { ArrowRight, CheckCircle2, CircleAlert, FlaskConical, Layers3, Play, ShieldCheck } from "lucide-react";
import { api } from "../api";
import { notify } from "../utils/toast";
import Dialog from "../components/Dialog";
import { DataTable, EmptyState, ErrorState, LoadingState, PageTitle, Panel, StatusBadge, TransactionLink } from "../components/Shared";
import { formatDate, formatMoney } from "../utils/format";

function requestKey() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export default function RecoveryLab() {
  const { refreshKey } = useOutletContext();
  const [payments, setPayments] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [limit, setLimit] = useState(25);
  const [batchResult, setBatchResult] = useState(null);
  const [individualResult, setIndividualResult] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [batchRunning, setBatchRunning] = useState(false);
  const [error, setError] = useState("");
  const selected = payments.find((payment) => payment.transactionId === selectedId);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => setLoading(true), 0);
    api.failedPayments({ page: 1, limit: 100 }, { signal: controller.signal })
      .then((response) => {
        setPayments(response.data || []);
        setSelectedId((current) => current || response.data?.[0]?.transactionId || "");
      })
      .catch((requestError) => {
        if (requestError.message !== "Request cancelled") setError(requestError.message);
      })
      .finally(() => {
        window.clearTimeout(timer);
        setLoading(false);
      });
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [refreshKey]);

  async function runIndividual() {
    setConfirmOpen(false);
    if (!selected) return;
    setRunning(true);
    setError("");
    try {
      const result = await api.recover(selected.transactionId, requestKey());
      setIndividualResult(result);
      notify("Individual simulation workflow completed");
      const response = await api.failedPayments({ page: 1, limit: 100 });
      setPayments(response.data || []);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setRunning(false);
    }
  }

  async function runBatch() {
    setBatchRunning(true);
    setError("");
    setBatchResult(null);
    try {
      setBatchResult(await api.batchRecover(limit));
      notify("Baseline batch completed");
      const response = await api.failedPayments({ page: 1, limit: 100 });
      setPayments(response.data || []);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBatchRunning(false);
    }
  }

  return (
    <>
      <PageTitle eyebrow="RECOVERY OPERATIONS" title="Recovery lab" description="Test the LangGraph individual workflow and deterministic baseline batch against actual failed payments." actions={<span className="simulation-pill"><FlaskConical size={14} /> SIMULATION ONLY</span>} />
      {error && <ErrorState error={error} />}
      <div className="lab-mode-banner"><div className="lab-banner-icon"><ShieldCheck size={18} /></div><div><strong>Policy constrained · no live payment actions</strong><p>Retries, payment updates, and outcomes are recorded as simulation data only. No gateway is connected.</p></div></div>
      <div className="recovery-lab-grid">
        <Panel title="Individual AI-assisted recovery" subtitle="LangGraph workflow: diagnose → policy → simulate → audit" className="lab-panel">
          {loading ? <LoadingState label="Loading failed payments" /> : payments.length ? (
            <>
              <label className="field-label" htmlFor="payment-select">Failed payment</label>
              <select id="payment-select" className="form-control" value={selectedId} onChange={(event) => {
                setSelectedId(event.target.value);
                setIndividualResult(null);
              }}>
                {payments.map((payment) => <option value={payment.transactionId} key={payment.id}>{payment.transactionId} · {formatMoney(payment.amount)} · {payment.failureReason?.replaceAll("_", " ") || payment.status}</option>)}
              </select>
              {selected && (
                <div className="selected-payment-card">
                  <div className="selected-payment-head"><div><TransactionLink id={selected.transactionId} /><small>{selected.customer?.name || "Unassigned customer"} · {selected.paymentMethod || "Unknown method"}</small></div><StatusBadge value={selected.status} /></div>
                  <div className="selected-payment-meta"><span>Amount <strong>{formatMoney(selected.amount)}</strong></span><span>Retries <strong>{selected.retryCount} / {selected.maxRetries}</strong></span><span>Failure <strong>{selected.failureReason?.replaceAll("_", " ") || "Unknown"}</strong></span></div>
                  {selected.customer?.optedOut && <div className="policy-warning"><CircleAlert size={14} /> Customer has opted out; the policy engine will reject recovery.</div>}
                </div>
              )}
              <div className="lab-action-row"><Link to={selected ? `/payments/${encodeURIComponent(selected.transactionId)}` : "/payments"} className="subtle-link">Investigate payment <ArrowRight size={14} /></Link><button className="button button-primary" disabled={!selected || running} onClick={() => setConfirmOpen(true)}>{running ? "Running…" : "Run individual workflow"}<Play size={14} /></button></div>
            </>
          ) : <EmptyState title="No failed payments" description="There are no failed or abandoned payments available for recovery." action={<Link className="button button-secondary" to="/simulator">Simulate payment</Link>} />}
          {individualResult && (
            <div className="lab-result">
              <div className="lab-result-heading"><CheckCircle2 size={16} /><strong>Workflow result</strong><StatusBadge value={individualResult.workflow?.actionStatus || individualResult.recovery?.status} /></div>
              <div className="result-inline-grid"><span>Strategy <strong>{individualResult.workflow?.selectedStrategy?.replaceAll("_", " ") || individualResult.recovery?.recommendedAction}</strong></span><span>Recovered <strong>{formatMoney(individualResult.workflow?.recoveredAmount || individualResult.recovery?.recoveredAmount)}</strong></span></div>
            </div>
          )}
        </Panel>
        <Panel title="Baseline batch recovery" subtitle="Deterministic rules only · independently processed from LangGraph" className="lab-panel batch-panel">
          <div className="batch-intro"><div className="batch-icon"><Layers3 size={19} /></div><div><strong>Run a bounded baseline batch</strong><p>Evaluates the next eligible failed payments and records skip reasons and simulated outcomes.</p></div></div>
          <label className="field-label" htmlFor="batch-limit">Maximum payments to process <span>Up to 50 per run</span></label>
          <div className="batch-control"><input id="batch-limit" className="form-control" type="number" min="1" max="50" value={limit} onChange={(event) => setLimit(Math.min(50, Math.max(1, Number(event.target.value) || 1)))} /><button className="button button-secondary" disabled={batchRunning || loading || !payments.length} onClick={runBatch}>{batchRunning ? "Processing…" : "Run baseline batch"}<ArrowRight size={14} /></button></div>
          <div className="batch-safety"><ShieldCheck size={15} /><span>Maximum 5 batch runs per hour. Locks prevent overlap with individual recovery requests.</span></div>
          {batchResult && (
            <div className="batch-summary">
              <div className="batch-stats">
                <div><strong>{batchResult.totalProcessed}</strong><span>Processed</span></div>
                <div><strong>{batchResult.recovered}</strong><span>Recovered</span></div>
                <div><strong>{batchResult.skipped}</strong><span>Skipped</span></div>
                <div><strong>{batchResult.recoveryRate}%</strong><span>Recovery rate</span></div>
              </div>
              <div className="batch-money"><span>Revenue at risk <strong>{formatMoney(batchResult.totalRevenueAtRisk)}</strong></span><span>Recovered <strong className="text-green">{formatMoney(batchResult.totalRecovered)}</strong></span></div>
              {batchResult.details?.length > 0 && <div className="batch-detail-list">{batchResult.details.slice(0, 6).map((item, index) => <div key={`${item.transactionId}-${index}`}><TransactionLink id={item.transactionId} /><StatusBadge value={item.status || (item.success ? "SUCCESS" : "FAILED")} /><span>{item.strategy?.replaceAll("_", " ") || item.reasons?.join(", ")}</span></div>)}</div>}
            </div>
          )}
        </Panel>
      </div>
      <Panel title="Eligible payment queue" subtitle="Failed and abandoned records returned by the backend" className="queue-panel">
        {loading ? <LoadingState label="Loading queue" /> : (
          <DataTable rows={payments} empty={<EmptyState title="Queue is clear" description="No failed or abandoned transactions currently need review." />} columns={[
            { key: "transactionId", label: "Transaction", render: (row) => <TransactionLink id={row.transactionId} /> },
            { key: "customer", label: "Customer", render: (row) => row.customer?.name || "Unassigned" },
            { key: "amount", label: "Amount", className: "numeric-cell", render: (row) => formatMoney(row.amount) },
            { key: "failureReason", label: "Failure", render: (row) => row.failureReason?.replaceAll("_", " ") || "—" },
            { key: "retryCount", label: "Retries", render: (row) => `${row.retryCount} / ${row.maxRetries}` },
            { key: "createdAt", label: "Created", render: (row) => formatDate(row.createdAt) },
            { key: "status", label: "Status", render: (row) => <StatusBadge value={row.status} /> }
          ]} />
        )}
      </Panel>
      {confirmOpen && <Dialog
        title="Run individual recovery?"
        description={`The LangGraph workflow will evaluate ${selected?.transactionId} and record a simulated action.`}
        onClose={() => setConfirmOpen(false)}
        footer={<><button className="button button-quiet" onClick={() => setConfirmOpen(false)}>Cancel</button><button className="button button-primary" onClick={runIndividual}>Confirm and run</button></>}
      ><div className="simulation-confirm"><div className="confirm-icon"><FlaskConical size={19} /></div><p>This workflow cannot charge the customer, send notifications, or schedule a real retry. Results are saved as simulated records.</p></div></Dialog>}
    </>
  );
}
