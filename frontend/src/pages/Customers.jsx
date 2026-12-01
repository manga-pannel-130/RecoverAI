import { useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { Search, Users } from "lucide-react";
import { api } from "../api";
import { DataTable, EmptyState, ErrorState, LoadingState, PageTitle, Pagination, StatusBadge } from "../components/Shared";
import { formatMoney } from "../utils/format";

export default function Customers() {
  const { refreshKey } = useOutletContext();
  const [result, setResult] = useState({ data: [], pagination: null });
  const [search, setSearch] = useState("");
  const [segment, setSegment] = useState("");
  const [optedOut, setOptedOut] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError("");
      api.customers({ page, limit: 20, search, segment, optedOut }, { signal: controller.signal })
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
  }, [page, search, segment, optedOut, refreshKey]);

  function filter(setter) {
    return (event) => {
      setter(event.target.value);
      setPage(1);
    };
  }

  return (
    <>
      <PageTitle eyebrow="CUSTOMER INTELLIGENCE" title="Customers" description="Review customer segments, lifetime value, payment outcomes, and recovery preferences." actions={<span className="count-chip"><Users size={15} /><strong>{result.pagination?.total ?? "—"}</strong> customers</span>} />
      <div className="toolbar-panel customers-toolbar">
        <label className="search-field"><Search size={16} /><input value={search} onChange={filter(setSearch)} placeholder="Search name or customer ID" aria-label="Search customers" /></label>
        <label className="select-field"><select value={segment} onChange={filter(setSegment)} aria-label="Filter by customer segment"><option value="">All segments</option><option value="PREMIUM">Premium</option><option value="STANDARD">Standard</option><option value="BASIC">Basic</option></select></label>
        <label className="select-field"><select value={optedOut} onChange={filter(setOptedOut)} aria-label="Filter by recovery opt-out"><option value="">All preferences</option><option value="false">Recovery allowed</option><option value="true">Opted out</option></select></label>
      </div>
      <section className="panel customers-panel">
        <div className="panel-heading"><div><h2>Customer directory</h2><p>Profile attributes and associated transaction volume</p></div><span className="result-count">{result.data.length} shown</span></div>
        {error && <ErrorState error={error} />}
        {loading && result.data.length === 0 ? <LoadingState label="Loading customers" /> : (
          <DataTable rows={result.data} empty={<EmptyState title="No customers found" description="Change your search or filters to see matching customers." />} columns={[
            { key: "customer", label: "Customer", render: (row) => <div className="customer-cell"><div className="customer-avatar small">{row.name?.charAt(0) || "C"}</div><div className="table-main"><Link to={`/customers/${encodeURIComponent(row.customerId)}`} className="customer-link">{row.name}</Link><small>{row.customerId}</small></div></div> },
            { key: "segment", label: "Segment", render: (row) => <span className={`segment-chip ${String(row.segment || "").toLowerCase()}`}>{row.segment || "Unsegmented"}</span> },
            { key: "lifetimeValue", label: "Lifetime value", className: "numeric-cell", render: (row) => <strong className="amount-text">{formatMoney(row.lifetimeValue)}</strong> },
            { key: "payments", label: "Payments", className: "numeric-cell", render: (row) => row._count?.payments ?? 0 },
            { key: "successful", label: "Successful", className: "numeric-cell", render: (row) => row.paymentStats?.successful ?? "—" },
            { key: "failed", label: "Failed", className: "numeric-cell", render: (row) => row.paymentStats?.failed ?? "—" },
            { key: "recoveries", label: "Recoveries", className: "numeric-cell", render: (row) => row._count?.recoveries ?? 0 },
            { key: "optedOut", label: "Preference", render: (row) => row.optedOut ? <StatusBadge value="OPTED_OUT" /> : <span className="preference-allowed">Allowed</span> }
          ]} />
        )}
        {result.pagination && <Pagination page={page} pages={result.pagination.pages} onChange={setPage} />}
      </section>
    </>
  );
}
