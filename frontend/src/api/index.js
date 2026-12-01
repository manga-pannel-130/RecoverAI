import { request, withQuery } from "./client";

export const api = {
  health: (options) => request("/health", options),
  configuration: (options) => request("/config", options),
  metrics: (options) => request("/metrics", options),
  payments: (params, options) => request(`/payments${withQuery(params)}`, options),
  failedPayments: (params, options) =>
    request(`/payments/failed${withQuery(params)}`, options),
  payment: (transactionId, options) =>
    request(`/payments/${encodeURIComponent(transactionId)}`, options),
  diagnose: (transactionId, options) =>
    request(`/ai/diagnose/${encodeURIComponent(transactionId)}`, {
      method: "POST",
      ...options
    }),
  recover: (transactionId, idempotencyKey, options) =>
    request(`/agent/recover/${encodeURIComponent(transactionId)}`, {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      ...options
    }),
  batchRecover: (limit, options) =>
    request("/batch/recover", { method: "POST", body: { limit }, ...options }),
  customers: (params, options) => request(`/customers${withQuery(params)}`, options),
  customer: (customerId, options) =>
    request(`/customers/${encodeURIComponent(customerId)}`, options),
  customerPayments: (customerId, params, options) =>
    request(
      `/customers/${encodeURIComponent(customerId)}/payments${withQuery(params)}`,
      options
    ),
  customerActivity: (customerId, params, options) =>
    request(
      `/customers/${encodeURIComponent(customerId)}/activity${withQuery(params)}`,
      options
    ),
  recoveries: (params, options) => request(`/recoveries${withQuery(params)}`, options),
  activity: (params, options) => request(`/activity${withQuery(params)}`, options),
  simulate: (body, options) =>
    request("/payments/simulate", { method: "POST", body, ...options })
};
