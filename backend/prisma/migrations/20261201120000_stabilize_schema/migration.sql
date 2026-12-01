ALTER TABLE "Customer"
  ALTER COLUMN "lifetimeValue" TYPE DECIMAL(14, 2)
  USING ROUND("lifetimeValue"::numeric, 2);

ALTER TABLE "Payment"
  ALTER COLUMN "amount" TYPE DECIMAL(14, 2)
  USING ROUND("amount"::numeric, 2),
  ALTER COLUMN "recoveredAmount" TYPE DECIMAL(14, 2)
  USING ROUND("recoveredAmount"::numeric, 2),
  ADD COLUMN "retryScheduledAt" TIMESTAMP(3),
  ADD COLUMN "recoveryLockId" TEXT,
  ADD COLUMN "recoveryLockedAt" TIMESTAMP(3);

ALTER TABLE "Recovery"
  ALTER COLUMN "expectedRecoveryValue" TYPE DECIMAL(14, 2)
  USING ROUND("expectedRecoveryValue"::numeric, 2),
  ALTER COLUMN "recoveredAmount" TYPE DECIMAL(14, 2)
  USING ROUND("recoveredAmount"::numeric, 2),
  ADD COLUMN "idempotencyKey" TEXT;

ALTER TABLE "AuditEvent"
  ALTER COLUMN "metadata" TYPE JSONB
  USING CASE
    WHEN "metadata" IS NULL THEN NULL
    ELSE "metadata"::jsonb
  END;

CREATE UNIQUE INDEX "Recovery_idempotencyKey_key" ON "Recovery"("idempotencyKey");
CREATE INDEX "Payment_status_createdAt_idx" ON "Payment"("status", "createdAt");
CREATE INDEX "AuditEvent_timestamp_idx" ON "AuditEvent"("timestamp");
DROP INDEX IF EXISTS "Customer_customerId_idx";

ALTER TABLE "Customer"
  ADD CONSTRAINT "Customer_lifetimeValue_nonnegative" CHECK ("lifetimeValue" >= 0);
ALTER TABLE "Payment"
  ADD CONSTRAINT "Payment_amount_nonnegative" CHECK ("amount" >= 0),
  ADD CONSTRAINT "Payment_recoveredAmount_nonnegative" CHECK ("recoveredAmount" >= 0),
  ADD CONSTRAINT "Payment_retryCounts_nonnegative" CHECK ("retryCount" >= 0 AND "maxRetries" >= 0);
ALTER TABLE "Recovery"
  ADD CONSTRAINT "Recovery_recoveredAmount_nonnegative" CHECK ("recoveredAmount" >= 0),
  ADD CONSTRAINT "Recovery_probability_range" CHECK (
    ("recoveryProbability" IS NULL OR ("recoveryProbability" >= 0 AND "recoveryProbability" <= 1))
    AND ("confidence" IS NULL OR ("confidence" >= 0 AND "confidence" <= 1))
  );
