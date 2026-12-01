const test = require("node:test");
const assert = require("node:assert/strict");
const { RecoveryWorkflow } = require("../services/recoveryWorkflow");

const basePayment = {
  id: "payment-1",
  transactionId: "TXN_TEST_001",
  customerId: "customer-1",
  amount: "20.00",
  status: "FAILED",
  failureReason: "TIMEOUT",
  retryCount: 0,
  maxRetries: 3,
  recovered: false,
  recoveredAmount: "0.00",
  retryScheduledAt: null
};
const baseCustomer = { id: "customer-1", customerId: "CUST_TEST", optedOut: false };

function createDatabase({
  payment = basePayment,
  customer = baseCustomer,
  claimCount = 1,
  existingRecovery = null
} = {}) {
  const updates = [];
  const auditEvents = [];
  let claims = 0;
  const tx = {
    payment: {
      update: async (args) => {
        updates.push(args);
        return args;
      }
    },
    recovery: {
      create: async ({ data }) => ({ id: "recovery-row", recoveryId: "REC_TEST", ...data })
    },
    auditEvent: {
      create: async ({ data }) => {
        auditEvents.push(data);
        return data;
      }
    }
  };
  const database = {
    payment: {
      findUnique: async () => payment,
      updateMany: async ({ data }) => {
        claims += 1;
        if (data.recoveryLockId) return { count: claimCount };
        return { count: 1 };
      }
    },
    customer: { findUnique: async () => customer },
    recovery: { findUnique: async () => existingRecovery },
    auditEvent: {
      create: async ({ data }) => {
        auditEvents.push(data);
        return data;
      }
    },
    $transaction: async (callback) => callback(tx)
  };
  return { database, updates, auditEvents, getClaims: () => claims };
}

function diagnosis(strategy, probability = 0.9) {
  return async () => ({
    source: "BASELINE",
    diagnosis: "Synthetic test diagnosis",
    recoverable: strategy !== "STOP",
    recoveryProbability: probability,
    strategy,
    confidence: 0.95,
    reason: "Test-only deterministic recommendation"
  });
}

test("LangGraph persists a successful simulated retry atomically", async () => {
  const originalRandom = Math.random;
  Math.random = () => 0;
  const { database, updates, auditEvents } = createDatabase();
  try {
    const result = await new RecoveryWorkflow({
      database,
      diagnose: diagnosis("RETRY_NOW", 0.9)
    }).execute("payment-1", "request-1");
    assert.equal(result.outcome.actionStatus, "SUCCESS");
    assert.equal(result.recovery.status, "SUCCESS");
    assert.equal(updates[0].data.retryCount.increment, 1);
    assert.equal(updates[0].data.status, "RECOVERED");
    assert.ok(auditEvents.some((event) => event.eventType === "RECOVERY_OUTCOME"));
  } finally {
    Math.random = originalRandom;
  }
});

test("failed simulated retries increment the attempt count and remain failed", async () => {
  const originalRandom = Math.random;
  Math.random = () => 1;
  const { database, updates } = createDatabase();
  try {
    const result = await new RecoveryWorkflow({
      database,
      diagnose: diagnosis("RETRY_NOW", 0.1)
    }).execute("payment-1", "failed-attempt");
    assert.equal(result.outcome.actionStatus, "FAILED");
    assert.equal(result.recovery.status, "FAILED");
    assert.equal(updates[0].data.retryCount.increment, 1);
    assert.equal("status" in updates[0].data, false);
  } finally {
    Math.random = originalRandom;
  }
});

test("scheduled, payment-update, and STOP strategies are recorded without claiming real actions", async (t) => {
  for (const [strategy, actionStatus, recoveryStatus] of [
    ["RETRY_LATER", "SCHEDULED", "SCHEDULED"],
    ["PAYMENT_UPDATE", "PENDING_UPDATE", "PENDING"],
    ["STOP", "STOPPED", "STOPPED"]
  ]) {
    await t.test(strategy, async () => {
      const { database, updates } = createDatabase();
      const result = await new RecoveryWorkflow({
        database,
        diagnose: diagnosis(strategy)
      }).execute("payment-1", `request-${strategy}`);
      assert.equal(result.outcome.actionStatus, actionStatus);
      assert.equal(result.recovery.status, recoveryStatus);
      assert.equal(result.actionResult.simulated, true);
      if (strategy === "RETRY_LATER") {
        assert.ok(updates[0].data.retryScheduledAt instanceof Date);
        assert.match(result.actionResult.description, /no background scheduler/);
      }
      if (strategy === "PAYMENT_UPDATE") {
        assert.match(result.actionResult.description, /no customer notification/);
      }
    });
  }
});

test("policy rejection is persisted as rejected and missing customers are safe", async () => {
  const { database, updates } = createDatabase({
    customer: { ...baseCustomer, optedOut: true }
  });
  const result = await new RecoveryWorkflow({
    database,
    diagnose: diagnosis("RETRY_NOW")
  }).execute("payment-1", "opted-out");
  assert.equal(result.policyCheckResult.allowed, false);
  assert.equal(result.recovery.status, "REJECTED");
  assert.ok(!result.actionResult);
  assert.equal(updates.length, 0);

  const noCustomer = createDatabase({ customer: null });
  const missingCustomerResult = await new RecoveryWorkflow({
    database: noCustomer.database,
    diagnose: diagnosis("STOP")
  }).execute("payment-1", "no-customer");
  assert.equal(missingCustomerResult.recovery.status, "REJECTED");
});

test("nonexistent, locked, and idempotently completed requests are handled safely", async () => {
  const missing = createDatabase({ payment: null });
  await assert.rejects(
    new RecoveryWorkflow({ database: missing.database }).execute("missing"),
    (error) => error.statusCode === 404
  );
  assert.equal(missing.getClaims(), 0);
  assert.equal(missing.auditEvents.length, 0);

  const locked = createDatabase({ claimCount: 0 });
  await assert.rejects(
    new RecoveryWorkflow({ database: locked.database }).execute("payment-1"),
    (error) => error.statusCode === 409
  );

  const prior = { id: "already-recorded", idempotencyKey: "payment-1:request-1" };
  const duplicate = createDatabase({ existingRecovery: prior });
  const result = await new RecoveryWorkflow({ database: duplicate.database })
    .execute("payment-1", "request-1");
  assert.equal(result.duplicate, true);
  assert.equal(result.recovery, prior);
  assert.equal(duplicate.getClaims(), 0);
});
