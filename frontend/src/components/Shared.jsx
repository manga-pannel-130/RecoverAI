import { AlertCircle, ArrowRight, LoaderCircle, Search } from "lucide-react";
import { Link } from "react-router-dom";

export function PageTitle({ eyebrow, title, description, actions }) {
  return (
    <div className="page-title">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export function Panel({ title, subtitle, action, children, className = "" }) {
  return (
    <section className={`panel ${className}`}>
      {(title || action) && (
        <div className="panel-heading">
          <div>
            {title && <h2>{title}</h2>}
            {subtitle && <p>{subtitle}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function MetricCard({ label, value, note, icon: Icon, tone = "cyan" }) {
  return (
    <article className={`metric-card tone-${tone}`}>
      <div className="metric-top">
        <span>{label}</span>
        {Icon && <span className="metric-icon"><Icon size={17} /></span>}
      </div>
      <strong>{value}</strong>
      {note && <small>{note}</small>}
    </article>
  );
}

export function StatusBadge({ value }) {
  const normalized = String(value || "UNKNOWN").toUpperCase();
  const tone = ["SUCCESS", "RECOVERED", "CONNECTED"].includes(normalized)
    ? "good"
    : ["FAILED", "STOPPED", "REJECTED", "DISCONNECTED", "ERROR"].includes(normalized)
      ? "bad"
      : ["PENDING", "SCHEDULED", "ABANDONED", "PROCESSING"].includes(normalized)
        ? "warn"
        : "neutral";
  return <span className={`status-badge ${tone}`}>{normalized.replaceAll("_", " ")}</span>;
}

export function LoadingState({ label = "Loading data" }) {
  return (
    <div className="loading-state" role="status" aria-label={label}>
      <LoaderCircle className="spin" size={20} />
      <span>{label}…</span>
      <div className="skeleton-line" />
      <div className="skeleton-line short" />
    </div>
  );
}

export function EmptyState({ title, description, action }) {
  return (
    <div className="empty-state">
      <div className="empty-icon"><Search size={19} /></div>
      <strong>{title}</strong>
      <p>{description}</p>
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry }) {
  return (
    <div className="error-state" role="alert">
      <AlertCircle size={18} />
      <div>
        <strong>Couldn’t load this data</strong>
        <p>{error || "The API request failed. Check the backend connection and retry."}</p>
      </div>
      {onRetry && <button className="button button-quiet" onClick={onRetry}>Retry</button>}
    </div>
  );
}

export function TransactionLink({ id }) {
  return <Link className="mono-link" to={`/payments/${encodeURIComponent(id)}`}>{id}</Link>;
}

export function CustomerLink({ id, name }) {
  if (!id) return <span className="muted">Unassigned</span>;
  return <Link to={`/customers/${encodeURIComponent(id)}`} className="customer-link">{name || id}</Link>;
}

export function Pagination({ page, pages, onChange }) {
  if (!pages || pages <= 1) return null;
  return (
    <div className="pagination">
      <span>Page {page} of {pages}</span>
      <div>
        <button className="button button-quiet" disabled={page <= 1} onClick={() => onChange(page - 1)}>Previous</button>
        <button className="button button-quiet" disabled={page >= pages} onClick={() => onChange(page + 1)}>
          Next <ArrowRight size={14} />
        </button>
      </div>
    </div>
  );
}

export function DataTable({ columns, rows, rowKey, empty, className = "" }) {
  if (!rows.length) return empty;
  return (
    <div className={`table-scroll ${className}`}>
      <table>
        <thead><tr>{columns.map((column) => <th key={column.key}>{column.label}</th>)}</tr></thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={rowKey ? rowKey(row) : row.id || index}>
              {columns.map((column) => (
                <td key={column.key} className={column.className || ""}>
                  {column.render ? column.render(row) : row[column.key] ?? "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

