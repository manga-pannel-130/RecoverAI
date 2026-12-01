const { v4: uuidv4 } = require("uuid");
const prisma = require("../config/prisma");

async function createAuditEvent(auditData, client = prisma) {
  return client.auditEvent.create({
    data: {
      eventId: auditData.eventId || uuidv4(),
      paymentId: auditData.paymentId,
      eventType: auditData.eventType,
      description: auditData.description,
      metadata: auditData.metadata,
      agent: auditData.agent || "SYSTEM",
      action: auditData.action,
      reason: auditData.reason,
      result: auditData.result
    }
  });
}

async function getAuditEventsByPaymentId(paymentId) {
  return prisma.auditEvent.findMany({
    where: { paymentId },
    orderBy: { timestamp: "desc" }
  });
}

async function getAuditEventsByType(eventType) {
  return prisma.auditEvent.findMany({
    where: { eventType },
    orderBy: { timestamp: "desc" }
  });
}

async function getAllAuditEvents() {
  return prisma.auditEvent.findMany({
    orderBy: { timestamp: "desc" }
  });
}

module.exports = {
  createAuditEvent,
  getAuditEventsByPaymentId,
  getAuditEventsByType,
  getAllAuditEvents
};
