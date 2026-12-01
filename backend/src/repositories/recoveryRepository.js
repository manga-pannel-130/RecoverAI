const { v4: uuidv4 } = require("uuid");
const prisma = require("../config/prisma");

async function createRecovery(recoveryData, client = prisma) {
  return client.recovery.create({
    data: {
      recoveryId: recoveryData.recoveryId || uuidv4(),
      idempotencyKey: recoveryData.idempotencyKey,
      paymentId: recoveryData.paymentId,
      customerId: recoveryData.customerId,
      diagnosis: recoveryData.diagnosis,
      recoveryProbability: recoveryData.recoveryProbability,
      confidence: recoveryData.confidence,
      expectedRecoveryValue: recoveryData.expectedRecoveryValue,
      recommendedAction: recoveryData.recommendedAction,
      actualAction: recoveryData.actualAction,
      status: recoveryData.status || "PENDING",
      recoveredAmount: recoveryData.recoveredAmount || 0,
      retryCount: recoveryData.retryCount || 0,
      reason: recoveryData.reason
    }
  });
}

async function getRecoveryByPaymentId(paymentId) {
  return prisma.recovery.findFirst({
    where: { paymentId },
    orderBy: { createdAt: "desc" }
  });
}

async function updateRecoveryStatus(recoveryId, status, updates = {}) {
  return prisma.recovery.update({
    where: { id: recoveryId },
    data: {
      status,
      ...updates
    }
  });
}

async function getRecoveriesByStatus(status) {
  return prisma.recovery.findMany({
    where: { status }
  });
}

async function getRecoveriesByCustomerId(customerId) {
  return prisma.recovery.findMany({
    where: { customerId }
  });
}

module.exports = {
  createRecovery,
  getRecoveryByPaymentId,
  updateRecoveryStatus,
  getRecoveriesByStatus,
  getRecoveriesByCustomerId
};
