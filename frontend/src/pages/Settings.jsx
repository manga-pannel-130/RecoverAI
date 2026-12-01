import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { CheckCircle2, CircleHelp, Code2, Moon } from "lucide-react";
import { api } from "../api";
import { API_BASE_URL } from "../api/client";
import { ErrorState, LoadingState, PageTitle, Panel, StatusBadge } from "../components/Shared";

export default function Settings() {
  const { connection, refreshKey } = useOutletContext();
  const [configuration, setConfiguration] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    api.configuration({ signal: controller.signal })
      .then(setConfiguration)
      .catch((requestError) => {
        if (requestError.message !== "Request cancelled") setError(requestError.message);
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [refreshKey]);

  return (
    <>
      <PageTitle eyebrow="PREFERENCES & CONFIGURATION" title="Settings" description="Application preferences and safe operational configuration details." />
      {error && <ErrorState error={error} />}
      <div className="settings-grid">
        <Panel title="Appearance" subtitle="A consistent monochrome interface for the operations workspace.">
          <div className="setting-row"><div className="setting-icon"><Moon size={17} /></div><div className="setting-copy"><strong>Interface theme</strong><span>Dark mode with black, white, and neutral gray accents.</span></div></div>
        </Panel>
        <Panel title="Backend connection" subtitle="Connection status is verified against the health endpoint.">
          <div className="setting-row"><div className="setting-icon"><CheckCircle2 size={17} /></div><div className="setting-copy"><strong>API availability</strong><span>{API_BASE_URL}</span></div><StatusBadge value={connection === "connected" ? "CONNECTED" : connection === "connecting" ? "CONNECTING" : "DISCONNECTED"} /></div>
          <div className="setting-row"><div className="setting-icon"><Code2 size={17} /></div><div className="setting-copy"><strong>AI diagnosis provider</strong><span>{loading ? "Checking configuration…" : configuration?.groqConfigured ? `Groq configured · ${configuration.model}` : "Groq not configured; deterministic baseline remains available."}</span></div>{loading ? <LoadingState label="Checking" /> : <StatusBadge value={configuration?.groqConfigured ? "CONFIGURED" : "BASELINE"} />}</div>
        </Panel>
        <Panel title="Simulation & privacy" subtitle="RecoverAI is an analytics and recovery simulation platform.">
          <div className="settings-disclaimer"><CircleHelp size={18} /><div><strong>No live payment processing</strong><p>The app does not connect to a payment gateway. No real charges, scheduled background retries, or customer notifications are performed. All recorded outcomes are synthetic simulations.</p></div></div>
          <div className="setting-row compact-setting"><div className="setting-copy"><strong>Application version</strong><span>RecoverAI v1.0.0 · API {configuration?.version || "1"}</span></div><span className="muted">Portfolio demo</span></div>
        </Panel>
        <Panel title="Deployment configuration" subtitle="Secrets stay on the backend; the frontend receives no credentials.">
          <div className="config-list"><div><span>Frontend API variable</span><code>VITE_API_BASE_URL</code></div><div><span>Groq credentials</span><code>Backend only</code></div><div><span>Database credentials</span><code>Backend only</code></div></div>
          <p className="muted settings-note">Configure the backend URL in the frontend host environment; configure database and Groq credentials only on the backend host.</p>
        </Panel>
      </div>
    </>
  );
}
