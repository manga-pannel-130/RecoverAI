const { randomUUID } = require("node:crypto");
const prisma = require("../config/prisma");
const { getBaselineRecoveryDecision, validateRecoveryConstraints } = require("./recoveryBaseline");

async function runBaselineBatch(limit, database = prisma) {
  const payments = await database.payment.findMany({
    where: {
      status: { in: ["FAILED", "ABANDONED"] },
      recovered: false
    },
    take: limit,
    orderBy: { createdAt: "asc" },
    include: { customer: true }
  });
  const results = {
    mode: "BASELINE_BATCH_SIMULATION",
    simulated: true,
    totalProcessed: payments.length,
    eligible: 0,
    retried: 0,
    recovered: 0,
    stopped: 0,
    skipped: 0,
    totalRevenueAtRisk: 0,
    totalRecovered: 0,
    details: []
  };

  for (const payment of payments) {
    const constraints = validateRecoveryConstraints(payment, payment.customer);
    if (constraints.length) {
      results.skipped += 1;
      results.details.push({
        transactionId: payment.transactionId,
        status: "SKIPPED",
        reasons: constraints
      });
      continue;
    }

    const lockId = randomUUID();
    const claim = await database.payment.updateMany({
      where: {
        id: payment.id,
        status: { in: ["FAILED", "ABANDONED"] },
        recovered: false,
        retryCount: { lt: payment.maxRetries },
        OR: [
          { recoveryLockId: null },
          { recoveryLockedAt: { lt: new Date(Date.now() - 15 * 60 * 1000) } }
        ]
      },
      data: { recoveryLockId: lockId, recoveryLockedAt: new Date() }
    });
    if (!claim.count) {
      results.skipped += 1;
      results.details.push({
        transactionId: payment.transactionId,
        status: "SKIPPED",
        reasons: ["Recovery is already being processed"]
      });
      continue;
    }

    try {
      const decision = getBaselineRecoveryDecision(payment.failureReason);
      const amount = Number(payment.amount);
      results.eligible += 1;
      results.totalRevenueAtRisk += amount;
      let actionStatus = "STOPPED";
      let recoveredAmount = 0;
      let retryScheduledAt = null;
      if (decision.action === "RETRY_NOW") {
        results.retried += 1;
        actionStatus = Math.random() < decision.probability ? "SUCCESS" : "FAILED";
        if (actionStatus === "SUCCESS") {
          recoveredAmount = amount;
          results.recovered += 1;
          results.totalRecovered += amount;
        }
      } else if (decision.action === "RETRY_LATER") {
        actionStatus = "SCHEDULED";
        retryScheduledAt = new Date(Date.now() + 60 * 60 * 1000);
      } else if (decision.action === "PAYMENT_UPDATE") {
        actionStatus = "PENDING_UPDATE";
      } else {
        results.stopped += 1;
      }

      await database.$transaction(async (tx) => {
        const paymentUpdate = {
          recoveryLockId: null,
          recoveryLockedAt: null
        };
        if (decision.action === "RETRY_NOW") {
          paymentUpdate.retryCount = { increment: 1 };
        }
        if (retryScheduledAt) paymentUpdate.retryScheduledAt = retryScheduledAt;
        if (actionStatus === "SUCCESS") {
          paymentUpdate.status = "RECOVERED";
          paymentUpdate.recovered = true;
          paymentUpdate.recoveredAmount = amount.toFixed(2);
        }
        await tx.payment.update({ where: { id: payment.id }, data: paymentUpdate });
        await tx.recovery.create({
          data: {
            paymentId: payment.id,
            customerId: payment.customerId,
            diagnosis: `Deterministic baseline assessment for ${payment.failureReason}`,
            recoveryProbability: decision.probability,
            confidence: decision.confidence,
            expectedRecoveryValue: (amount * decision.probability).toFixed(2),
            recommendedAction: decision.action,
            actualAction: decision.action,
            status:
              actionStatus === "SUCCESS"
                ? "SUCCESS"
                : actionStatus === "SCHEDULED"
                  ? "SCHEDULED"
                  : actionStatus === "STOPPED"
                    ? "STOPPED"
                    : actionStatus === "PENDING_UPDATE"
                      ? "PENDING"
                      : "FAILED",
            recoveredAmount: recoveredAmount.toFixed(2),
            retryCount:
              payment.retryCount + (decision.action === "RETRY_NOW" ? 1 : 0),
            reason: decision.reason
          }
        });
        await tx.auditEvent.create({
          data: {
            paymentId: payment.id,
            eventType: "BASELINE_BATCH_RECOVERY",
            description: `Batch baseline action: ${decision.action}`,
            metadata: {
              simulated: true,
              status: actionStatus,
              retryScheduledAt: retryScheduledAt?.toISOString() || null
            },
            agent: "BATCH_PROCESSOR",
            result: actionStatus
          }
        });
      });
      results.details.push({
        transactionId: payment.transactionId,
        amount,
        strategy: decision.action,
        status: actionStatus,
        success: actionStatus === "SUCCESS",
        retryScheduledAt
      });
    } catch (error) {
      await database.payment.updateMany({
        where: { id: payment.id, recoveryLockId: lockId },
        data: { recoveryLockId: null, recoveryLockedAt: null }
      });
      throw error;
    }
  }

  results.totalRevenueAtRisk = Math.round(results.totalRevenueAtRisk * 100) / 100;
  results.totalRecovered = Math.round(results.totalRecovered * 100) / 100;
  results.recoveryRate =
    results.eligible > 0
      ? Math.round((results.recovered / results.eligible) * 10000) / 100
      : 0;
  return results;
}

module.exports = { runBaselineBatch };
