import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useOutletContext, useParams } from "react-router-dom";
import { ArrowLeft, ArrowUpRight, Bot, CheckCircle2, Clock3, Copy, FlaskConical, ShieldCheck, Sparkles } from "lucide-react";
import { api } from "../api";
import { notify } from "../utils/toast";
import Dialog from "../components/Dialog";
import { DataTable, ErrorState, LoadingState, PageTitle, Panel, StatusBadge } from "../components/Shared";
import { formatDate, formatMoney } from "../utils/format";

function randomKey() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export default function PaymentInvestigation() {
  const { transactionId } = useParams();
  const { refreshKey } = useOutletContext();
  const [payment, setPayment] = useState(null);
  const [diagnosis, setDiagnosis] = useState(null);
  const [workflow, setWorkflow] = useState(null);
  const [loading, setLoading] = useState(true);
  const [diagnosing, setDiagnosing] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadPayment = useCallback((signal) => {
    setLoading(true);
    setError("");
    api.payment(transactionId, { signal })
      .then(setPayment)
      .catch((requestError) => {
        if (requestError.message !== "Request cancelled") setError(requestError.message);
      })
      .finally(() => setLoading(false));
  }, [transactionId]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => loadPayment(controller.signal), 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [loadPayment, refreshKey]);

  const eligible =
    payment &&
    ["FAILED", "ABANDONED"].includes(payment.status) &&
    !payment.recovered &&
    payment.retryCount < payment.maxRetries &&
    !payment.customer?.optedOut;
  const policyReasons = useMemo(() => {
    if (!payment) return [];
    const reasons = [];
    if (!payment.customer) reasons.push("Customer record is unavailable.");
    if (payment.customer?.optedOut) reasons.push("Customer opted out of recovery.");
    if (payment.retryCount >= payment.maxRetries) reasons.push("Retry limit reached.");
    if (payment.recovered || ["SUCCESS", "RECOVERED"].includes(payment.status)) reasons.push("Payment is already successful or recovered.");
    if (!["FAILED", "ABANDONED"].includes(payment.status)) reasons.push("Payment status is not eligible.");
    return reasons;
  }, [payment]);

  async function runDiagnosis() {
    setDiagnosing(true);
    setError("");
    setNotice("");
    try {
      const result = await api.diagnose(transactionId);
      setDiagnosis(result);
      setNotice(`Diagnosis completed using ${result.source} rules.`);
      notify(`Diagnosis ready · ${result.source} recommendation`);
      loadPayment();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setDiagnosing(false);
    }
  }

  async function runRecovery() {
    setConfirmOpen(false);
    setRecovering(true);
    setError("");
    setNotice("");
    try {
      const result = await api.recover(transactionId, randomKey());
      setWorkflow(result);
      setNotice(result.duplicate ? "This request was already processed." : "Simulated recovery workflow completed.");
      notify(result.duplicate ? "Existing idempotent result returned" : "Simulated recovery completed");
      loadPayment();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setRecovering(false);
    }
  }

  async function copyTransaction() {
    try {
      await navigator.clipboard.writeText(payment.transactionId);
      setNotice("Transaction ID copied.");
      notify("Transaction ID copied to clipboard");
    } catch {
      setNotice("Clipboard access is unavailable in this browser.");
    }
  }

  return (
    <>
      <div className="back-link-row"><Link to="/payments" className="back-link"><ArrowLeft size={15} /> Back to payments</Link><span className="crumb-slash">/</span><span className="mono-muted">{transactionId}</span></div>
      <PageTitle eyebrow="PAYMENT INVESTIGATION" title="Transaction details" description="Review the event history, diagnose the failure, and simulate a policy-constrained recovery." actions={payment && <StatusBadge value={payment.status} />} />
      {error && <ErrorState error={error} onRetry={() => loadPayment()} />}
      {notice && <div className="inline-notice"><CheckCircle2 size={16} />{notice}</div>}
      {loading && !payment ? <LoadingState label="Loading transaction" /> : payment && (
        <>
          <div className="investigation-grid">
            <Panel title="Payment summary" subtitle="Transaction record from the backend" className="investigation-summary">
              <div className="payment-amount-block"><span>Payment amount</span><strong>{formatMoney(payment.amount)}</strong><span className="status-line"><StatusBadge value={payment.status} /> <button className="text-icon-button" onClick={copyTransaction} title="Copy transaction ID"><Copy size={14} /> Copy ID</button></span></div>
              <div className="detail-grid">
                <div><span>Transaction ID</span><strong className="mono-value">{payment.transactionId}</strong></div>
                <div><span>Payment method</span><strong>{payment.paymentMethod || "—"}</strong></div>
                <div><span>Failure reason</span><strong>{payment.failureReason?.replaceAll("_", " ") || "—"}</strong></div>
                <div><span>Created</span><strong>{formatDate(payment.createdAt, { timeStyle: "short" })}</strong></div>
                <div><span>Retry count</span><strong>{payment.retryCount} / {payment.maxRetries}</strong></div>
                <div><span>Recovered amount</span><strong>{formatMoney(payment.recoveredAmount)}</strong></div>
                <div><span>Scheduled retry</span><strong>{payment.retryScheduledAt ? formatDate(payment.retryScheduledAt, { dateStyle: "medium", timeStyle: "short" }) : "—"}</strong></div>
                <div><span>Recovery eligibility</span><strong className={eligible ? "text-green" : "text-amber"}>{eligible ? "Eligible for simulation" : "Not eligible"}</strong></div>
              </div>
              {payment.customer && (
                <div className="customer-summary">
                  <div className="customer-avatar">{payment.customer.name?.charAt(0) || "C"}</div>
                  <div><small>CUSTOMER</small><Link to={`/customers/${encodeURIComponent(payment.customer.customerId)}`}>{payment.customer.name}</Link><span>{payment.customer.segment || "Unsegmented"} · LTV {formatMoney(payment.customer.lifetimeValue)}</span></div>
                  {payment.customer.optedOut && <StatusBadge value="OPTED_OUT" />}
                </div>
              )}
            </Panel>
            <Panel title="Diagnosis" subtitle="AI-assisted recommendation with deterministic fallback" action={<span className={`source-tag ${diagnosis?.source === "AI" ? "ai" : ""}`}>{diagnosis?.source || "NOT RUN"}</span>} className="diagnosis-panel">
              {diagnosis ? (
                <div className="diagnosis-result">
                  <div className="diagnosis-callout"><span className="diagnosis-spark"><Sparkles size={16} /></span><div><strong>{diagnosis.diagnosis}</strong><p>{diagnosis.reason}</p></div></div>
                  <div className="diagnosis-stats">
                    <div><span>Recoverability</span><strong className={diagnosis.recoverable ? "text-green" : "text-amber"}>{diagnosis.recoverable ? "Recoverable" : "Not recoverable"}</strong></div>
                    <div><span>Recovery estimate</span><strong>{Math.round(diagnosis.recoveryProbability * 100)}%</strong></div>
                    <div><span>Confidence</span><strong>{Math.round(diagnosis.confidence * 100)}%</strong></div>
                    <div><span>Recommended strategy</span><strong className="strategy-text">{diagnosis.strategy?.replaceAll("_", " ")}</strong></div>
                  </div>
                  <div className="estimate-note"><ShieldCheck size={14} /> Probability and confidence are heuristic estimates used by this simulation, not calibrated predictions.</div>
                </div>
              ) : (
                <div className="diagnosis-empty"><div className="diagnosis-empty-icon"><Bot size={21} /></div><strong>No diagnosis has been run</strong><p>Use Groq when configured; if unavailable, RecoverAI returns the deterministic baseline.</p></div>
              )}
              <button className="button button-secondary full-button" disabled={diagnosing} onClick={runDiagnosis}>{diagnosing ? "Analyzing…" : diagnosis ? "Run diagnosis again" : "Run diagnosis"}{!diagnosing && <Sparkles size={15} />}</button>
            </Panel>
          </div>
          <div className="action-strip">
            <div className="action-explanation"><div className="action-icon"><FlaskConical size={18} /></div><div><strong>Recovery workflow</strong><p>LangGraph policy check · simulated actions only</p></div></div>
            <div className="action-buttons">
              {!eligible && policyReasons.length > 0 && <span className="muted">{policyReasons[0]}</span>}
              <button className="button button-primary" disabled={!eligible || recovering} onClick={() => setConfirmOpen(true)}>{recovering ? "Running workflow…" : "Execute simulated recovery"}<ArrowUpRight size={15} /></button>
            </div>
          </div>
          {workflow && (
            <Panel title="Latest workflow result" subtitle="This action did not charge a payment method or contact the customer." className="result-panel">
              <div className="workflow-result-grid">
                <div><span>Action status</span><StatusBadge value={workflow.workflow?.actionStatus || workflow.recovery?.status || "UNKNOWN"} /></div>
                <div><span>Selected strategy</span><strong>{workflow.workflow?.selectedStrategy?.replaceAll("_", " ") || workflow.recovery?.recommendedAction?.replaceAll("_", " ") || "—"}</strong></div>
                <div><span>Diagnosis source</span><strong>{workflow.workflow?.diagnosisSource || diagnosis?.source || "BASELINE"}</strong></div>
                <div><span>Recovered amount</span><strong>{formatMoney(workflow.workflow?.recoveredAmount || workflow.recovery?.recoveredAmount)}</strong></div>
                <div><span>Expected value</span><strong>{formatMoney(workflow.workflow?.expectedRecoveryValue || workflow.recovery?.expectedRecoveryValue)}</strong></div>
                <div><span>Workflow ID</span><strong className="mono-value">{workflow.recovery?.recoveryId || "Existing idempotent result"}</strong></div>
              </div>
            </Panel>
          )}
          <div className="dashboard-bottom">
            <Panel title="Recovery history" subtitle="Recorded recommendations and simulated outcomes">
              <DataTable rows={payment.recoveries || []} empty={<div className="compact-empty">No recovery attempts recorded.</div>} columns={[
                { key: "createdAt", label: "Created", render: (row) => formatDate(row.createdAt, { timeStyle: "short" }) },
                { key: "recommendedAction", label: "Recommendation", render: (row) => row.recommendedAction?.replaceAll("_", " ") || "—" },
                { key: "status", label: "Outcome", render: (row) => <StatusBadge value={row.status} /> },
                { key: "recoveryProbability", label: "Estimate", render: (row) => `${Math.round(Number(row.recoveryProbability || 0) * 100)}%` },
                { key: "recoveredAmount", label: "Recovered", className: "numeric-cell", render: (row) => formatMoney(row.recoveredAmount) }
              ]} />
            </Panel>
            <Panel title="Audit timeline" subtitle="Why each simulated operation was taken">
              {(payment.auditEvents || []).length ? (
                <div className="timeline">
                  {payment.auditEvents.map((event) => (
                    <div className="timeline-event" key={event.id}>
                      <div className="timeline-marker"><Clock3 size={13} /></div>
                      <div className="timeline-body"><div className="timeline-title"><strong>{event.eventType.replaceAll("_", " ")}</strong><span>{formatDate(event.timestamp, { timeStyle: "short" })}</span></div><p>{event.description || event.reason || "Recorded audit event"}</p><small>{event.agent || "SYSTEM"}{event.result ? ` · ${event.result}` : ""}</small></div>
                    </div>
                  ))}
                </div>
              ) : <div className="compact-empty">No audit events have been recorded.</div>}
            </Panel>
          </div>
        </>
      )}
      {confirmOpen && <Dialog
        title="Execute simulated recovery?"
        description={`RecoverAI will run the policy checks and simulation workflow for ${transactionId}.`}
        onClose={() => setConfirmOpen(false)}
        footer={<><button className="button button-quiet" onClick={() => setConfirmOpen(false)}>Cancel</button><button className="button button-primary" onClick={runRecovery}>Confirm simulation</button></>}
      >
        <div className="simulation-confirm"><div className="confirm-icon"><FlaskConical size={19} /></div><p>This does not charge a payment method, schedule a real retry, or send a customer notification. It records a simulated result and audit history.</p></div>
      </Dialog>}
    </>
  );
}
