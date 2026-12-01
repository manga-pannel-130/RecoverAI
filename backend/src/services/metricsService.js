const prisma = require("../config/prisma");

const money = (value) => Number(value || 0);
const rounded = (value) => Math.round(value * 100) / 100;

function createBreakdown() {
  return {
    total: 0,
    success: 0,
    failed: 0,
    abandoned: 0,
    recovered: 0,
    totalAmount: 0,
    recoveredAmount: 0
  };
}

function addAggregate(breakdown, row) {
  const count = row._count._all;
  const amount = money(row._sum.amount);
  const recoveredAmount = money(row._sum.recoveredAmount);
  breakdown.total += count;
  breakdown.totalAmount += amount;
  if (row.status === "SUCCESS") breakdown.success += count;
  if (row.status === "FAILED") breakdown.failed += count;
  if (row.status === "ABANDONED") breakdown.abandoned += count;
  if (row.status === "RECOVERED") {
    breakdown.recovered += count;
    breakdown.recoveredAmount += recoveredAmount;
  }
}

async function getRevenueMetrics(database = prisma) {
  const [byStatus, byMethodStatus, bySegmentStatus, byFailureReason] =
    await Promise.all([
      database.payment.groupBy({
        by: ["status"],
        _count: { _all: true },
        _sum: { amount: true, recoveredAmount: true }
      }),
      database.payment.groupBy({
        by: ["paymentMethod", "status"],
        _count: { _all: true },
        _sum: { amount: true, recoveredAmount: true }
      }),
      database.$queryRaw`
        SELECT COALESCE(c."segment", 'UNKNOWN') AS "segment",
          p."status" AS "status",
          COUNT(*)::int AS "count",
          COALESCE(SUM(p."amount"), 0) AS "amount",
          COALESCE(SUM(p."recoveredAmount"), 0) AS "recoveredAmount"
        FROM "Payment" p
        LEFT JOIN "Customer" c ON c."id" = p."customerId"
        GROUP BY c."segment", p."status"
      `,
      database.payment.groupBy({
        by: ["failureReason", "status"],
        where: { status: { in: ["FAILED", "ABANDONED", "RECOVERED"] } },
        _count: { _all: true },
        _sum: { amount: true, recoveredAmount: true }
      })
    ]);

  const summary = {
    totalTransactions: 0,
    successfulTransactions: 0,
    failedTransactions: 0,
    abandonedTransactions: 0,
    recoveredTransactions: 0,
    totalRevenue: 0,
    successfulRevenue: 0,
    revenueAtRisk: 0,
    recoveredRevenue: 0,
    overallSuccessRate: 0,
    recoveryRate: 0
  };
  for (const row of byStatus) {
    const count = row._count._all;
    const amount = money(row._sum.amount);
    summary.totalTransactions += count;
    summary.totalRevenue += amount;
    if (row.status === "SUCCESS") {
      summary.successfulTransactions = count;
      summary.successfulRevenue = amount;
    } else if (row.status === "FAILED") {
      summary.failedTransactions = count;
      summary.revenueAtRisk += amount;
    } else if (row.status === "ABANDONED") {
      summary.abandonedTransactions = count;
      summary.revenueAtRisk += amount;
    } else if (row.status === "RECOVERED") {
      summary.recoveredTransactions = count;
      summary.recoveredRevenue = money(row._sum.recoveredAmount);
    }
  }

  const byPaymentMethod = {};
  for (const row of byMethodStatus) {
    const method = row.paymentMethod || "UNKNOWN";
    byPaymentMethod[method] ||= createBreakdown();
    addAggregate(byPaymentMethod[method], row);
  }

  const byCustomerSegment = {};
  for (const row of bySegmentStatus) {
    const segment = row.segment || "UNKNOWN";
    byCustomerSegment[segment] ||= createBreakdown();
    const aggregate = byCustomerSegment[segment];
    aggregate.total += row.count;
    aggregate.totalAmount += money(row.amount);
    if (row.status === "SUCCESS") aggregate.success += row.count;
    if (row.status === "FAILED") aggregate.failed += row.count;
    if (row.status === "ABANDONED") aggregate.abandoned += row.count;
    if (row.status === "RECOVERED") {
      aggregate.recovered += row.count;
      aggregate.recoveredAmount += money(row.recoveredAmount);
    }
  }

  const failureCohort = { count: 0, recovered: 0 };
  const byFailureReasonMap = {};
  for (const row of byFailureReason) {
    const reason = row.failureReason || "UNKNOWN";
    const count = row._count._all;
    const amount = money(row._sum.amount);
    const recoveredAmount = money(row._sum.recoveredAmount);
    byFailureReasonMap[reason] ||= {
      count: 0,
      totalAmount: 0,
      recoveredCount: 0,
      recoveredAmount: 0
    };
    const breakdown = byFailureReasonMap[reason];
    breakdown.count += count;
    breakdown.totalAmount += amount;
    if (row.status === "RECOVERED") {
      breakdown.recoveredCount += count;
      breakdown.recoveredAmount += recoveredAmount;
    }
    if (row.failureReason) {
      failureCohort.count += count;
      if (row.status === "RECOVERED") failureCohort.recovered += count;
    }
  }

  summary.overallSuccessRate =
    summary.totalTransactions > 0
      ? rounded(
          ((summary.successfulTransactions + summary.recoveredTransactions) /
            summary.totalTransactions) *
            100
        )
      : 0;
  summary.recoveryRate =
    failureCohort.count > 0
      ? rounded((failureCohort.recovered / failureCohort.count) * 100)
      : 0;
  for (const breakdown of [
    ...Object.values(byPaymentMethod),
    ...Object.values(byCustomerSegment)
  ]) {
    breakdown.totalAmount = rounded(breakdown.totalAmount);
    breakdown.recoveredAmount = rounded(breakdown.recoveredAmount);
  }
  for (const breakdown of Object.values(byFailureReasonMap)) {
    breakdown.totalAmount = rounded(breakdown.totalAmount);
    breakdown.recoveredAmount = rounded(breakdown.recoveredAmount);
  }
  for (const key of [
    "totalRevenue",
    "successfulRevenue",
    "revenueAtRisk",
    "recoveredRevenue"
  ]) {
    summary[key] = rounded(summary[key]);
  }

  return {
    timestamp: new Date().toISOString(),
    definitions: {
      overallSuccessRate:
        "Successful plus recovered transactions divided by all transactions.",
      recoveryRate:
        "Recovered transactions divided by recovered plus still-failed/abandoned payments that have a failure reason.",
      revenueAtRisk:
        "Amount of payments currently failed or abandoned; recovered revenue is reported separately."
    },
    summary,
    byPaymentMethod,
    byCustomerSegment,
    byFailureReason: byFailureReasonMap
  };
}

module.exports = { getRevenueMetrics };
