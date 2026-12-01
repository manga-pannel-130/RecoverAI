const test = require("node:test");
const assert = require("node:assert/strict");
const { runBaselineBatch } = require("../services/batchRecovery");

function payment(id, failureReason, customer = { id: `c-${id}`, optedOut: false }) {
  return {
    id,
    transactionId: `TXN_${id}`,
    customerId: customer?.id || null,
    customer,
    amount: "10.00",
    status: "FAILED",
    failureReason,
    retryCount: 0,
    maxRetries: 3,
    recovered: false
  };
}

function fakeDatabase(payments, lockedIds = []) {
  const persisted = [];
  return {
    persisted,
    payment: {
      findMany: async () => payments,
      updateMany: async ({ where, data }) => ({
        count: data.recoveryLockId && lockedIds.includes(where.id) ? 0 : 1
      })
    },
    $transaction: async (callback) =>
      callback({
        payment: {
          update: async (record) => persisted.push({ type: "payment", ...record })
        },
        recovery: {
          create: async (record) => persisted.push({ type: "recovery", ...record })
        },
        auditEvent: {
          create: async (record) => persisted.push({ type: "audit", ...record })
        }
      })
  };
}

test("baseline batch records simulated outcomes and skips opted-out customers", async () => {
  const originalRandom = Math.random;
  Math.random = () => 0;
  const database = fakeDatabase([
    payment("one", "NETWORK_ERROR"),
    payment("two", "INSUFFICIENT_FUNDS"),
    payment("three", "TIMEOUT", { id: "c-three", optedOut: true })
  ]);
  try {
    const result = await runBaselineBatch(10, database);
    assert.equal(result.mode, "BASELINE_BATCH_SIMULATION");
    assert.equal(result.totalProcessed, 3);
    assert.equal(result.eligible, 2);
    assert.equal(result.recovered, 1);
    assert.equal(result.skipped, 1);
    assert.equal(result.totalRevenueAtRisk, 20);
    assert.equal(result.totalRecovered, 10);
    assert.equal(result.details[1].status, "SCHEDULED");
    assert.ok(database.persisted.some((record) => record.type === "audit"));
  } finally {
    Math.random = originalRandom;
  }
});

test("batch skips a payment already claimed by an individual recovery", async () => {
  const database = fakeDatabase([payment("locked", "NETWORK_ERROR")], ["locked"]);
  const result = await runBaselineBatch(1, database);
  assert.equal(result.skipped, 1);
  assert.equal(result.eligible, 0);
  assert.match(result.details[0].reasons[0], /already being processed/);
  assert.equal(database.persisted.length, 0);
});
