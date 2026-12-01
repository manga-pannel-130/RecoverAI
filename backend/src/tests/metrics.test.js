const test = require("node:test");
const assert = require("node:assert/strict");
const { getRevenueMetrics } = require("../services/metricsService");

function databaseWith(payments) {
  const grouped = (fields, filter = {}) => {
    const filtered = payments.filter((payment) => {
      if (filter.status?.in && !filter.status.in.includes(payment.status)) return false;
      return true;
    });
    const groups = new Map();
    for (const payment of filtered) {
      const key = fields.map((field) => payment[field] ?? "null").join("::");
      const row = groups.get(key) || {
        ...Object.fromEntries(fields.map((field) => [field, payment[field] ?? null])),
        _count: { _all: 0 },
        _sum: { amount: 0, recoveredAmount: 0 }
      };
      row._count._all += 1;
      row._sum.amount += Number(payment.amount);
      row._sum.recoveredAmount += Number(payment.recoveredAmount);
      groups.set(key, row);
    }
    return [...groups.values()];
  };
  return {
    payment: { groupBy: async ({ by, where }) => grouped(by, where) },
    $queryRaw: async () => {
      const rows = new Map();
      for (const payment of payments) {
        const segment = payment.customer?.segment || "UNKNOWN";
        const key = `${segment}::${payment.status}`;
        const row = rows.get(key) || {
          segment,
          status: payment.status,
          count: 0,
          amount: 0,
          recoveredAmount: 0
        };
        row.count += 1;
        row.amount += Number(payment.amount);
        row.recoveredAmount += Number(payment.recoveredAmount);
        rows.set(key, row);
      }
      return [...rows.values()];
    }
  };
}

test("recovery metrics include recovered payments in the failure cohort denominator", async () => {
  const metrics = await getRevenueMetrics(
    databaseWith([
      {
        amount: "20.00",
        status: "FAILED",
        recovered: false,
        recoveredAmount: "0.00",
        failureReason: "TIMEOUT",
        paymentMethod: "CARD",
        customer: { segment: "STANDARD" }
      },
      {
        amount: "30.00",
        status: "RECOVERED",
        recovered: true,
        recoveredAmount: "30.00",
        failureReason: "TIMEOUT",
        paymentMethod: "CARD",
        customer: { segment: "STANDARD" }
      },
      {
        amount: "10.00",
        status: "ABANDONED",
        recovered: false,
        recoveredAmount: "0.00",
        failureReason: null,
        paymentMethod: "UPI",
        customer: null
      },
      {
        amount: "40.00",
        status: "SUCCESS",
        recovered: false,
        recoveredAmount: "0.00",
        failureReason: null,
        paymentMethod: "UPI",
        customer: { segment: "PREMIUM" }
      }
    ])
  );

  assert.equal(metrics.summary.totalTransactions, 4);
  assert.equal(metrics.summary.recoveryRate, 50);
  assert.equal(metrics.summary.revenueAtRisk, 30);
  assert.equal(metrics.summary.recoveredRevenue, 30);
  assert.equal(metrics.summary.successfulRevenue, 40);
  assert.equal(metrics.byFailureReason.TIMEOUT.count, 2);
  assert.equal(metrics.byFailureReason.TIMEOUT.recoveredCount, 1);
  assert.equal(metrics.byPaymentMethod.CARD.recovered, 1);
});

test("empty metrics return finite zero rates and values", async () => {
  const metrics = await getRevenueMetrics(databaseWith([]));
  assert.equal(metrics.summary.overallSuccessRate, 0);
  assert.equal(metrics.summary.recoveryRate, 0);
  assert.equal(metrics.summary.revenueAtRisk, 0);
  assert.ok(Number.isFinite(metrics.summary.totalRevenue));
});
