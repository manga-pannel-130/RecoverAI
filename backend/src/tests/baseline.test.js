const test = require("node:test");
const assert = require("node:assert/strict");
const {
  getBaselineRecoveryDecision,
  validateRecoveryConstraints,
  calculateExpectedRecoveryValue
} = require("../services/recoveryBaseline");
const { FAILURE_REASONS } = require("../config/constants");

test("baseline has a deterministic, valid decision for every supported failure", () => {
  for (const reason of FAILURE_REASONS) {
    const first = getBaselineRecoveryDecision(reason);
    const second = getBaselineRecoveryDecision(reason);
    assert.deepEqual(first, second);
    assert.ok(first.probability >= 0 && first.probability <= 1);
    assert.ok(["RETRY_NOW", "RETRY_LATER", "PAYMENT_UPDATE", "STOP"].includes(first.action));
  }
});

test("unknown failures stop without inventing recoverability", () => {
  assert.deepEqual(getBaselineRecoveryDecision("NOT_A_REAL_REASON"), {
    action: "STOP",
    probability: 0,
    confidence: 1,
    reason: "Unknown failure reason - cannot recommend recovery"
  });
});

test("recovery constraints block ineligible payments and missing customers", () => {
  const payment = {
    status: "FAILED",
    recovered: false,
    retryCount: 3,
    maxRetries: 3,
    failureReason: "TIMEOUT",
    amount: "12.50"
  };
  assert.deepEqual(validateRecoveryConstraints(payment, null), [
    "Customer record is unavailable",
    "Maximum retry limit reached"
  ]);
  assert.ok(
    validateRecoveryConstraints(
      { ...payment, status: "SUCCESS", retryCount: 0 },
      { optedOut: true }
    ).length >= 2
  );
});

test("expected recovery value uses cents and rejects invalid probability", () => {
  assert.equal(
    calculateExpectedRecoveryValue({ amount: "19.99" }, 0.85),
    16.99
  );
  assert.throws(
    () => calculateExpectedRecoveryValue({ amount: 10 }, 1.1),
    /must be valid/
  );
});
