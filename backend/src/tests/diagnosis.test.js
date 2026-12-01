const test = require("node:test");
const assert = require("node:assert/strict");
const {
  diagnosisPaymentFailure,
  diagnoseWithAI,
  parseAIResponse
} = require("../services/aiDiagnosis");

const payment = {
  id: "payment-1",
  transactionId: "TXN_TEST_001",
  amount: "20.00",
  status: "FAILED",
  recovered: false,
  failureReason: "TIMEOUT",
  paymentMethod: "CARD",
  retryCount: 0,
  maxRetries: 3,
  customerId: "customer-1"
};
const customer = {
  id: "customer-1",
  customerId: "CUST_TEST",
  name: "Synthetic Customer",
  segment: "STANDARD",
  lifetimeValue: "100.00",
  optedOut: false,
  communicationPreference: "EMAIL"
};
const mockDatabase = {
  payment: {
    findUnique: async () => payment,
    findMany: async () => [{ status: "SUCCESS" }]
  },
  customer: { findUnique: async () => customer },
  recovery: { findMany: async () => [] }
};

test("diagnosis parser accepts a complete structured response", () => {
  assert.deepEqual(
    parseAIResponse(
      JSON.stringify({
        diagnosis: "Temporary network interruption",
        recoverable: true,
        recoveryProbability: 0.75,
        strategy: "RETRY_NOW",
        confidence: 0.8,
        reason: "Network errors are often temporary"
      })
    ),
    {
      diagnosis: "Temporary network interruption",
      recoverable: true,
      recoveryProbability: 0.75,
      strategy: "RETRY_NOW",
      confidence: 0.8,
      reason: "Network errors are often temporary"
    }
  );
});

test("diagnosis parser rejects malformed and out-of-range data", () => {
  assert.throws(() => parseAIResponse("not-json"), /malformed JSON/);
  assert.throws(
    () =>
      parseAIResponse(
        JSON.stringify({
          diagnosis: "Failure",
          recoverable: true,
          recoveryProbability: 2,
          strategy: "RETRY_NOW",
          confidence: 0.8,
          reason: "Try again"
        })
      ),
    /did not match/
  );
  assert.throws(
    () =>
      parseAIResponse(
        JSON.stringify({
          diagnosis: "Failure",
          recoverable: true,
          recoveryProbability: 0.5,
          strategy: "SOMETHING_ELSE",
          confidence: 0.8,
          reason: "Try again"
        })
      ),
    /did not match/
  );
});

test("missing credentials use a deterministic baseline diagnosis", async () => {
  const diagnosis = await diagnosisPaymentFailure("payment-1", mockDatabase, null);
  assert.equal(diagnosis.source, "BASELINE");
  assert.equal(diagnosis.strategy, "RETRY_NOW");
  assert.equal(diagnosis.recoveryProbability, 0.8);
  assert.equal(await diagnoseWithAI({}, null), null);
});

test("AI response failures fall back instead of stopping diagnosis", async () => {
  const unavailableClient = {
    chat: {
      completions: {
        create: async () => {
          throw Object.assign(new Error("timeout"), { code: "ETIMEDOUT" });
        }
      }
    }
  };
  const diagnosis = await diagnosisPaymentFailure(
    "payment-1",
    mockDatabase,
    unavailableClient
  );
  assert.equal(diagnosis.source, "BASELINE");
});

test("malformed Groq output uses the baseline recommendation", async () => {
  const malformedClient = {
    chat: {
      completions: {
        create: async () => ({ choices: [{ message: { content: "not JSON" } }] })
      }
    }
  };
  const diagnosis = await diagnosisPaymentFailure(
    "payment-1",
    mockDatabase,
    malformedClient
  );
  assert.equal(diagnosis.source, "BASELINE");
  assert.equal(diagnosis.strategy, "RETRY_NOW");
});

test("valid structured Groq responses are selected as AI recommendations", async () => {
  const client = {
    chat: {
      completions: {
        create: async () => ({
          choices: [{
            message: {
              content: JSON.stringify({
                diagnosis: "Transient timeout",
                recoverable: true,
                recoveryProbability: 0.72,
                strategy: "RETRY_NOW",
                confidence: 0.9,
                reason: "A transient interruption may clear on retry."
              })
            }
          }]
        })
      }
    }
  };
  const diagnosis = await diagnosisPaymentFailure("payment-1", mockDatabase, client);
  assert.equal(diagnosis.source, "AI");
  assert.equal(diagnosis.strategy, "RETRY_NOW");
  assert.equal(diagnosis.recoveryProbability, 0.72);
});
