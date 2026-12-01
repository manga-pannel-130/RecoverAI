const test = require("node:test");
const assert = require("node:assert/strict");
const { app, toApiValue } = require("../server");

test("API serialization preserves dates and removes internal recovery locks", () => {
  const timestamp = new Date("2026-01-02T03:04:05.000Z");
  assert.deepEqual(
    toApiValue({ createdAt: timestamp, recoveryLockId: "private-lock" }),
    { createdAt: "2026-01-02T03:04:05.000Z" }
  );
});

test("API rejects invalid pagination before querying the database", async () => {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/payments?limit=101`);
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /limit must be between/);
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  }
});

test("API rejects an excessive batch before accessing payment records", async () => {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/batch/recover`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ limit: 5000 })
    });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /limit must be between/);
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  }
});

test("API rejects invalid payment bodies and idempotency tokens without database access", async () => {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    const invalidPayment = await fetch(`http://127.0.0.1:${port}/api/payments/simulate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ customerId: "CUST_TEST", amount: -5 })
    });
    assert.equal(invalidPayment.status, 400);

    const invalidKey = await fetch(`http://127.0.0.1:${port}/api/agent/recover/TXN_TEST_001`, {
      method: "POST",
      headers: { "Idempotency-Key": "invalid/key" }
    });
    assert.equal(invalidKey.status, 400);

    const configuration = await fetch(`http://127.0.0.1:${port}/api/config`);
    const configBody = await configuration.json();
    assert.equal(configuration.status, 200);
    assert.equal(typeof configBody.groqConfigured, "boolean");
    assert.equal("apiKey" in configBody, false);
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  }
});
