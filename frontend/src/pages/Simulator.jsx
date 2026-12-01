import { useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { ArrowRight, CheckCircle2, CreditCard, FlaskConical, Plus } from "lucide-react";
import { api } from "../api";
import { notify } from "../utils/toast";
import { EmptyState, ErrorState, LoadingState, PageTitle, Panel, StatusBadge } from "../components/Shared";
import { formatDate, formatMoney } from "../utils/format";

const methods = ["CARD", "UPI", "NETBANKING", "WALLET"];

export default function Simulator() {
  const { refreshKey } = useOutletContext();
  const [customers, setCustomers] = useState([]);
  const [customerId, setCustomerId] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("CARD");
  const [payment, setPayment] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [validation, setValidation] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => setLoading(true), 0);
    api.customers({ page: 1, limit: 100 }, { signal: controller.signal })
      .then((response) => {
        setCustomers(response.data || []);
        setCustomerId((current) => current || response.data?.[0]?.customerId || "");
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

  async function submit(event) {
    event.preventDefault();
    const numericAmount = Number(amount);
    if (!customerId) {
      setValidation("Select a customer before simulating a payment.");
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > 1000000) {
      setValidation("Enter an amount greater than 0 and no more than 1,000,000.");
      return;
    }
    setValidation("");
    setError("");
    setSubmitting(true);
    setPayment(null);
    try {
      const result = await api.simulate({ customerId, amount: numericAmount, paymentMethod: method });
      setPayment(result);
      notify("Synthetic payment saved");
      setAmount("");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <PageTitle eyebrow="DEMO PAYMENT FLOW" title="Payment simulator" description="Create a synthetic transaction to explore diagnosis and recovery workflows." actions={<span className="simulation-pill"><FlaskConical size={14} /> SIMULATED</span>} />
      <div className="simulator-layout">
        <Panel title="Create a payment attempt" subtitle="The result is randomly simulated and saved to the demo database." className="simulator-form-panel">
          <form onSubmit={submit} className="simulator-form">
            <label className="field-label" htmlFor="sim-customer">Customer</label>
            {loading ? <LoadingState label="Loading customer list" /> : customers.length ? <select id="sim-customer" className="form-control" value={customerId} onChange={(event) => setCustomerId(event.target.value)} required>
              {customers.map((customer) => <option value={customer.customerId} key={customer.id}>{customer.name} · {customer.customerId}{customer.optedOut ? " · opted out" : ""}</option>)}
            </select> : <EmptyState title="No customers available" description="Add demo customers to the database before simulating a payment." />}
            <label className="field-label" htmlFor="sim-amount">Payment amount</label>
            <div className="amount-input"><span>$</span><input id="sim-amount" type="number" min="0.01" max="1000000" step="0.01" inputMode="decimal" placeholder="0.00" value={amount} onChange={(event) => setAmount(event.target.value)} required /></div>
            <label className="field-label" htmlFor="sim-method">Payment method</label>
            <select id="sim-method" className="form-control" value={method} onChange={(event) => setMethod(event.target.value)}>{methods.map((item) => <option key={item} value={item}>{item}</option>)}</select>
            {validation && <p className="form-error">{validation}</p>}
            {error && <ErrorState error={error} />}
            <button type="submit" className="button button-primary full-button" disabled={submitting || loading || !customers.length}>{submitting ? "Simulating…" : "Simulate payment"}<CreditCard size={15} /></button>
            <div className="form-privacy"><CheckCircle2 size={14} /> Synthetic data only. No gateway or real customer payment is involved.</div>
          </form>
        </Panel>
        <Panel title="Simulation outcomes" subtitle="A real API response is shown here after submission." className="simulator-result-panel">
          {payment ? (
            <div className="simulation-result">
              <div className="result-success-mark"><CheckCircle2 size={21} /></div>
              <div className="result-title"><strong>Payment simulation complete</strong><StatusBadge value={payment.status} /></div>
              <div className="result-detail-list"><div><span>Transaction ID</span><strong className="mono-value">{payment.transactionId}</strong></div><div><span>Amount</span><strong>{formatMoney(payment.amount)}</strong></div><div><span>Method</span><strong>{payment.paymentMethod}</strong></div><div><span>Failure reason</span><strong>{payment.failureReason?.replaceAll("_", " ") || "—"}</strong></div><div><span>Created</span><strong>{formatDate(payment.createdAt, { timeStyle: "short" })}</strong></div></div>
              {["FAILED", "ABANDONED"].includes(payment.status) ? <Link className="button button-primary full-button" to={`/payments/${encodeURIComponent(payment.transactionId)}`}>Investigate this payment <ArrowRight size={15} /></Link> : <Link className="button button-secondary full-button" to="/payments">Open payment ledger <ArrowRight size={15} /></Link>}
            </div>
          ) : <div className="simulator-empty"><div className="simulator-empty-icon"><Plus size={20} /></div><strong>Ready to simulate</strong><p>Choose a customer, amount, and payment method. RecoverAI will return a synthetic outcome from the backend.</p></div>}
        </Panel>
      </div>
    </>
  );
}
