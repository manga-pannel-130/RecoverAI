import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  BarChart3,
  ChevronLeft,
  CircleDollarSign,
  Command,
  CreditCard,
  FlaskConical,
  LayoutDashboard,
  Menu,
  RefreshCw,
  Settings,
  Users,
  X
} from "lucide-react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { api } from "../api";

const navigation = [
  { label: "Overview", to: "/", icon: LayoutDashboard, end: true },
  { label: "Payments", to: "/payments", icon: CreditCard },
  { label: "Recovery lab", to: "/recovery", icon: FlaskConical },
  { label: "Customers", to: "/customers", icon: Users },
  { label: "Analytics", to: "/analytics", icon: BarChart3 },
  { label: "Activity", to: "/activity", icon: Activity },
  { label: "Settings", to: "/settings", icon: Settings }
];

function pageName(pathname) {
  if (pathname.startsWith("/payments/")) return "Payment investigation";
  if (pathname.startsWith("/customers/")) return "Customer details";
  if (pathname === "/simulator") return "Payment simulator";
  return navigation.find((item) => item.to === pathname)?.label || "Overview";
}

export default function AppShell() {
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [connection, setConnection] = useState("connecting");
  const [toasts, setToasts] = useState([]);

  useEffect(() => {
    let active = true;
    let controller;
    const check = () => {
      controller?.abort();
      controller = new AbortController();
      api.health({ signal: controller.signal })
        .then((health) => {
          if (active) setConnection(health.database === "connected" ? "connected" : "error");
        })
        .catch(() => {
          if (active) setConnection("disconnected");
        });
    };
    check();
    const interval = window.setInterval(check, 30000);
    return () => {
      active = false;
      controller?.abort();
      window.clearInterval(interval);
    };
  }, [refreshKey]);

  useEffect(() => {
    const showToast = (event) => {
      const id = `${Date.now()}-${Math.random()}`;
      setToasts((items) => [...items, { id, ...event.detail }].slice(-4));
      window.setTimeout(
        () => setToasts((items) => items.filter((item) => item.id !== id)),
        4200
      );
    };
    window.addEventListener("recoverai:toast", showToast);
    return () => window.removeEventListener("recoverai:toast", showToast);
  }, []);

  const outletContext = useMemo(
    () => ({ refreshKey, connection }),
    [refreshKey, connection]
  );
  const connectionText = {
    connecting: "Connecting",
    connected: "Connected",
    disconnected: "Disconnected",
    error: "API error"
  }[connection];

  return (
    <div className={`app-shell ${collapsed ? "sidebar-collapsed" : ""}`}>
      {mobileOpen && <button className="mobile-scrim visible" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}
      <aside className={`sidebar ${mobileOpen ? "mobile-open" : ""}`}>
        <div className="brand-row">
          <div className="brand-mark"><CircleDollarSign size={19} strokeWidth={2.2} /></div>
          <div className="brand-copy"><strong>recover<span>ai</span></strong><small>PAYMENT INTELLIGENCE</small></div>
          <button className="icon-button mobile-close" aria-label="Close navigation" onClick={() => setMobileOpen(false)}><X size={18} /></button>
        </div>
        <div className="workspace-switcher">
          <div className="workspace-avatar">R</div>
          <div><strong>Recovery workspace</strong><small>Demo environment</small></div>
          <span className="workspace-dot" />
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav className="side-nav" aria-label="Main navigation">
          {navigation.map(({ label, to, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} title={collapsed ? label : undefined} onClick={() => setMobileOpen(false)}>
              <Icon size={18} strokeWidth={1.8} /><span>{label}</span>
              {label === "Recovery lab" && <span className="nav-live-dot" />}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-status">
            <span className={`connection-dot ${connection}`} />
            <span>{connectionText}</span>
            <span className="status-small">API</span>
          </div>
          <div className="simulation-note"><span className="simulation-icon"><Command size={13} /></span><span>Simulation mode<br /><small>No live transactions</small></span></div>
          <div className="sidebar-version">RECOVERAI <span>v1.0.0</span></div>
        </div>
        <button
          className="collapse-button"
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          onClick={() => setCollapsed((value) => !value)}
        >
          <ChevronLeft size={16} />
        </button>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setMobileOpen(true)}><Menu size={19} /></button>
            <div className="breadcrumb"><span>RecoverAI</span><span className="crumb-slash">/</span><strong>{pageName(location.pathname)}</strong></div>
          </div>
          <div className="topbar-actions">
            <div className={`topbar-connection ${connection}`}><span className={`connection-dot ${connection}`} />{connectionText}</div>
            <span className="topbar-divider" />
            <button
              className="icon-button"
              title="Refresh current page"
              aria-label="Refresh current page"
              onClick={() => setRefreshKey((key) => key + 1)}
            ><RefreshCw size={17} /></button>
            <Link to="/simulator" className="button button-primary topbar-simulate"><span>Simulate payment</span><CreditCard size={15} /></Link>
            <div className="profile-chip"><span className="profile-initial">D</span><span>Demo operator</span></div>
          </div>
        </header>
        <div className="content-area">
          <Outlet context={outletContext} />
        </div>
      </main>
      <div className="toast-region" aria-live="polite" aria-relevant="additions">
        {toasts.map((toast) => <div key={toast.id} className={`toast toast-${toast.tone}`}><span className="toast-indicator" /><span>{toast.message}</span><button aria-label="Dismiss notification" onClick={() => setToasts((items) => items.filter((item) => item.id !== toast.id))}>×</button></div>)}
      </div>
    </div>
  );
}
