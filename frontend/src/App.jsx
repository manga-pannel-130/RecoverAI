import { lazy, Suspense } from "react";
import { Link, Route, Routes } from "react-router-dom";
import "./App.css";
import AppShell from "./components/AppShell";
import { LoadingState } from "./components/Shared";

const Activity = lazy(() => import("./pages/Activity"));
const Analytics = lazy(() => import("./pages/Analytics"));
const CustomerDetails = lazy(() => import("./pages/CustomerDetails"));
const Customers = lazy(() => import("./pages/Customers"));
const Overview = lazy(() => import("./pages/Overview"));
const PaymentInvestigation = lazy(() => import("./pages/PaymentInvestigation"));
const Payments = lazy(() => import("./pages/Payments"));
const RecoveryLab = lazy(() => import("./pages/RecoveryLab"));
const Settings = lazy(() => import("./pages/Settings"));
const Simulator = lazy(() => import("./pages/Simulator"));

function NotFound() {
  return (
    <div className="not-found">
      <span className="eyebrow">404 · PAGE NOT FOUND</span>
      <h1>This page isn’t in the workspace.</h1>
      <p>Use the sidebar to return to a RecoverAI operations view.</p>
      <Link to="/" className="button button-primary">Go to overview</Link>
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Suspense fallback={<LoadingState label="Opening overview" />}><Overview /></Suspense>} />
        <Route path="payments" element={<Suspense fallback={<LoadingState label="Opening payments" />}><Payments /></Suspense>} />
        <Route path="payments/:transactionId" element={<Suspense fallback={<LoadingState label="Opening investigation" />}><PaymentInvestigation /></Suspense>} />
        <Route path="recovery" element={<Suspense fallback={<LoadingState label="Opening recovery lab" />}><RecoveryLab /></Suspense>} />
        <Route path="customers" element={<Suspense fallback={<LoadingState label="Opening customers" />}><Customers /></Suspense>} />
        <Route path="customers/:customerId" element={<Suspense fallback={<LoadingState label="Opening customer" />}><CustomerDetails /></Suspense>} />
        <Route path="analytics" element={<Suspense fallback={<LoadingState label="Opening analytics" />}><Analytics /></Suspense>} />
        <Route path="activity" element={<Suspense fallback={<LoadingState label="Opening activity" />}><Activity /></Suspense>} />
        <Route path="settings" element={<Suspense fallback={<LoadingState label="Opening settings" />}><Settings /></Suspense>} />
        <Route path="simulator" element={<Suspense fallback={<LoadingState label="Opening simulator" />}><Simulator /></Suspense>} />
        <Route path="*" element={<Suspense fallback={<LoadingState />}><NotFound /></Suspense>} />
      </Route>
    </Routes>
  );
}
