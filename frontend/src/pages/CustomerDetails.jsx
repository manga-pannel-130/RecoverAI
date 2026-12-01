import { useEffect, useMemo, useState } from "react";
import { Link, useOutletContext, useParams } from "react-router-dom";
import { ArrowLeft, ArrowUpRight, Mail, Phone, ShieldCheck, UserRound } from "lucide-react";
import { api } from "../api";
import { DataTable, EmptyState, ErrorState, LoadingState, MetricCard, PageTitle, Panel, StatusBadge, TransactionLink } from "../components/Shared";
import { formatDate, formatMoney } from "../utils/format";

export default function CustomerDetails() {
  const { customerId } = useParams();
  const { refreshKey } = useOutletContext();
  const [customer, setCustomer] = useState(null);
  const [activity, setActivity] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const loadingTimer = window.setTimeout(() => {
      setLoading(true);
      setError("");
    }, 0);
    Promise.all([
      api.customer(customerId, { signal: controller.signal }),
      api.customerActivity(customerId, { page: 1, limit: 20 }, { signal: controller.signal })
    ])
      .then(([profile, events]) => {
        setCustomer(profile);
        setActivity(events.data || []);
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
  }, [customerId, refreshKey]);

  const payments = customer?.payments || [];
  const successCount = payments.filter((payment) => ["SUCCESS", "RECOVERED"].includes(payment.status)).length;
  const failedCount = payments.filter((payment) => ["FAILED", "ABANDONED"].includes(payment.status)).length;
  const successRate = payments.length ? Math.round((successCount / payments.length) * 100) : 0;
  const recoveries = useMemo(() => customer?.recoveries || [], [customer]);

  return (
    <>
      <div className="back-link-row"><Link to="/customers" className="back-link"><ArrowLeft size={15} /> Back to customers</Link><span className="crumb-slash">/</span><span>{customerId}</span></div>
      {error && <ErrorState error={error} />}
      {loading && !customer ? <LoadingState label="Loading customer" /> : customer && (
        <>
          <PageTitle eyebrow="CUSTOMER PROFILE" title={customer.name} description={`Customer ID ${customer.customerId} · Joined ${formatDate(customer.createdAt)}`} actions={customer.optedOut ? <StatusBadge value="OPTED_OUT" /> : <span className="preference-allowed"><ShieldCheck size={14} /> Recovery allowed</span>} />
          <div className="customer-profile-card">
            <div className="profile-large-avatar">{customer.name?.charAt(0) || <UserRound size={25} />}</div>
            <div className="customer-profile-main"><span className={`segment-chip ${String(customer.segment || "").toLowerCase()}`}>{customer.segment || "Unsegmented"}</span><h2>{customer.name}</h2><div className="profile-contact">{customer.email && <span><Mail size={14} />{customer.email}</span>}{customer.phone && <span><Phone size={14} />{customer.phone}</span>}</div></div>
            <div className="profile-ltv"><small>LIFETIME VALUE</small><strong>{formatMoney(customer.lifetimeValue)}</strong></div>
          </div>
          <div className="metric-grid customer-metrics">
            <MetricCard label="Total payments" value={payments.length} note="Recent history (up to 100)" icon={ArrowUpRight} tone="cyan" />
            <MetricCard label="Successful" value={successCount} note={`${successRate}% success rate`} icon={ShieldCheck} tone="green" />
            <MetricCard label="Failed / abandoned" value={failedCount} note="Current transaction history" icon={UserRound} tone="amber" />
            <MetricCard label="Recovery actions" value={recoveries.length} note="Recorded attempts" icon={ArrowUpRight} tone="violet" />
          </div>
          <div className="dashboard-bottom">
            <Panel title="Payment history" subtitle="Most recent transactions associated with this customer">
              <DataTable rows={payments} empty={<EmptyState title="No payment history" description="No transactions are associated with this customer." />} columns={[
                { key: "transactionId", label: "Transaction", render: (row) => <TransactionLink id={row.transactionId} /> },
                { key: "amount", label: "Amount", className: "numeric-cell", render: (row) => formatMoney(row.amount) },
                { key: "paymentMethod", label: "Method", render: (row) => row.paymentMethod || "—" },
                { key: "status", label: "Status", render: (row) => <StatusBadge value={row.status} /> },
                { key: "failureReason", label: "Failure", render: (row) => row.failureReason?.replaceAll("_", " ") || "—" },
                { key: "createdAt", label: "Date", render: (row) => formatDate(row.createdAt) }
              ]} />
            </Panel>
            <Panel title="Recovery history" subtitle="Simulated policy decisions and outcomes">
              <DataTable rows={recoveries} empty={<EmptyState title="No recovery history" description="Recovery attempts will be recorded here." />} columns={[
                { key: "createdAt", label: "Date", render: (row) => formatDate(row.createdAt) },
                { key: "recommendedAction", label: "Strategy", render: (row) => row.recommendedAction?.replaceAll("_", " ") || "—" },
                { key: "status", label: "Outcome", render: (row) => <StatusBadge value={row.status} /> },
                { key: "recoveredAmount", label: "Amount", className: "numeric-cell", render: (row) => formatMoney(row.recoveredAmount) }
              ]} />
            </Panel>
          </div>
          <Panel title="Customer audit activity" subtitle="Recent decisions and simulated operations associated with this customer">
            {activity.length ? <div className="timeline">
              {activity.map((event) => <div className="timeline-event" key={event.id}>
                <div className="timeline-marker"><ShieldCheck size={13} /></div>
                <div className="timeline-body"><div className="timeline-title"><strong>{event.eventType.replaceAll("_", " ")}</strong><span>{formatDate(event.timestamp, { timeStyle: "short" })}</span></div><p>{event.description || event.reason || "Recorded audit event"}</p><small>{event.payment?.transactionId || "Payment"} · {event.agent || "SYSTEM"}</small></div>
              </div>)}
            </div> : <div className="compact-empty">No customer audit activity has been recorded.</div>}
          </Panel>
        </>
      )}
    </>
  );
}
