import { useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { ArrowDownUp, Search, SlidersHorizontal } from "lucide-react";
import { api } from "../api";
import { CustomerLink, DataTable, EmptyState, ErrorState, LoadingState, PageTitle, Pagination, StatusBadge, TransactionLink } from "../components/Shared";
import { formatDate, formatMoney } from "../utils/format";

const statuses = ["", "INITIATED", "PROCESSING", "PENDING", "SUCCESS", "FAILED", "ABANDONED", "RETRYING", "RECOVERING", "RECOVERED", "IRRECOVERABLE"];
const methods = ["", "CARD", "UPI", "NETBANKING", "WALLET"];
const failureReasons = ["", "NETWORK_ERROR", "TIMEOUT", "INSUFFICIENT_FUNDS", "BANK_DECLINED", "CARD_EXPIRED", "AUTHENTICATION_FAILED", "LIMIT_EXCEEDED", "GATEWAY_TIMEOUT", "BANK_SERVER_UNAVAILABLE", "INVALID_PAYMENT_DETAILS"];

export default function Payments() {
  const { refreshKey } = useOutletContext();
  const [result, setResult] = useState({ data: [], pagination: null });
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [method, setMethod] = useState("");
  const [reason, setReason] = useState("");
  const [sort, setSort] = useState("createdAt");
  const [direction, setDirection] = useState("desc");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError("");
      api.payments(
        { page, limit: 20, search, status, paymentMethod: method, failureReason: reason, sort, direction },
        { signal: controller.signal }
      )
        .then(setResult)
        .catch((requestError) => {
          if (requestError.message !== "Request cancelled") setError(requestError.message);
        })
        .finally(() => setLoading(false));
    }, search ? 220 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [page, search, status, method, reason, sort, direction, refreshKey]);

  function setFilter(setter) {
    return (event) => {
      setter(event.target.value);
      setPage(1);
    };
  }

  return (
    <>
      <PageTitle eyebrow="PAYMENT OPERATIONS" title="Payments" description="Search, filter, and investigate recorded payment transactions." actions={<span className="count-chip"><strong>{result.pagination?.total ?? "—"}</strong> transactions</span>} />
      <div className="toolbar-panel">
        <label className="search-field">
          <Search size={16} />
          <input value={search} onChange={setFilter(setSearch)} placeholder="Search transaction or customer" aria-label="Search payments" />
        </label>
        <label className="select-field">
          <SlidersHorizontal size={15} />
          <select value={status} onChange={setFilter(setStatus)} aria-label="Filter by status">
            {statuses.map((item) => <option key={item} value={item}>{item ? item.replaceAll("_", " ") : "All statuses"}</option>)}
          </select>
        </label>
        <label className="select-field">
          <select value={method} onChange={setFilter(setMethod)} aria-label="Filter by payment method">
            {methods.map((item) => <option key={item} value={item}>{item || "All methods"}</option>)}
          </select>
        </label>
        <label className="select-field reason-filter">
          <select value={reason} onChange={setFilter(setReason)} aria-label="Filter by failure reason">
            {failureReasons.map((item) => <option key={item} value={item}>{item ? item.replaceAll("_", " ") : "All failure reasons"}</option>)}
          </select>
        </label>
        <label className="select-field sort-field">
          <ArrowDownUp size={15} />
          <select value={`${sort}:${direction}`} onChange={(event) => {
            const [nextSort, nextDirection] = event.target.value.split(":");
            setSort(nextSort);
            setDirection(nextDirection);
          }} aria-label="Sort payments">
            <option value="createdAt:desc">Newest first</option>
            <option value="createdAt:asc">Oldest first</option>
            <option value="amount:desc">Highest amount</option>
            <option value="amount:asc">Lowest amount</option>
            <option value="status:asc">Status A–Z</option>
          </select>
        </label>
      </div>
      <section className="panel payments-panel">
        <div className="panel-heading">
          <div><h2>Transaction ledger</h2><p>Payment attempts and their current recovery status</p></div>
          <span className="result-count"><span className="live-dot" />{result.data.length} shown</span>
        </div>
        {error && <ErrorState error={error} />}
        {loading && result.data.length === 0 ? <LoadingState label="Loading payments" /> : (
          <DataTable
            rows={result.data}
            className="payments-table"
            empty={<EmptyState title="No matching payments" description="Try changing your filters, or simulate a payment to add a record." action={<Link className="button button-secondary" to="/simulator">Open simulator</Link>} />}
            columns={[
              { key: "transactionId", label: "Transaction", render: (row) => <div className="table-main"><TransactionLink id={row.transactionId} /><small>{formatDate(row.createdAt, { timeStyle: "short" })}</small></div> },
              { key: "customer", label: "Customer", render: (row) => <div className="table-main"><CustomerLink id={row.customer?.customerId} name={row.customer?.name} /><small>{row.customer?.customerId || "No customer ID"}</small></div> },
              { key: "amount", label: "Amount", className: "numeric-cell", render: (row) => <strong className="amount-text">{formatMoney(row.amount)}</strong> },
              { key: "paymentMethod", label: "Method", render: (row) => <span className="method-chip">{row.paymentMethod || "—"}</span> },
              { key: "status", label: "Status", render: (row) => <StatusBadge value={row.status} /> },
              { key: "failureReason", label: "Failure reason", render: (row) => row.failureReason ? <span className="reason-text">{row.failureReason.replaceAll("_", " ")}</span> : <span className="muted">—</span> },
              { key: "retryCount", label: "Retries", className: "numeric-cell", render: (row) => <span className="retry-text">{row.retryCount}<small> / {row.maxRetries}</small></span> },
              { key: "recovered", label: "Recovery", render: (row) => <span className={row.recovered ? "recovery-mark yes" : "recovery-mark"}>{row.recovered ? "Recovered" : row.status === "FAILED" || row.status === "ABANDONED" ? "At risk" : "—"}</span> }
            ]}
          />
        )}
        {result.pagination && <Pagination page={page} pages={result.pagination.pages} onChange={setPage} />}
      </section>
    </>
  );
}
