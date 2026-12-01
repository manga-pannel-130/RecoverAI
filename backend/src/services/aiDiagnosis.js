const prisma = require("../config/prisma");
const { getBaselineRecoveryDecision } = require("./recoveryBaseline");
const { RECOVERY_STRATEGIES } = require("../config/constants");

let groqClient = null;

if (process.env.GROQ_API_KEY) {
  const Groq = require("groq-sdk");
  groqClient = new Groq({
    apiKey: process.env.GROQ_API_KEY,
    timeout: Number(process.env.GROQ_TIMEOUT_MS) || 12000,
    maxRetries: 1
  });
}

async function buildRecoveryContext(payment, customer, database = prisma) {
  const [paymentHistory, recoveryHistory] = customer
    ? await Promise.all([
        database.payment.findMany({
          where: { customerId: customer.id },
          orderBy: { createdAt: "desc" },
          take: 10,
          select: { status: true }
        }),
        database.recovery.findMany({
          where: { customerId: customer.id },
          orderBy: { createdAt: "desc" },
          take: 5,
          select: { status: true }
        })
      ])
    : [[], []];

  const successfulPayments = paymentHistory.filter(
    (record) => record.status === "SUCCESS" || record.status === "RECOVERED"
  ).length;

  return {
    transactionId: payment.transactionId,
    amount: Number(payment.amount),
    status: payment.status,
    paymentMethod: payment.paymentMethod,
    failureReason: payment.failureReason,
    retryCount: payment.retryCount,
    maxRetries: payment.maxRetries,
    customer: customer
      ? {
          customerId: customer.customerId,
          segment: customer.segment,
          lifetimeValue: Number(customer.lifetimeValue),
          optedOut: customer.optedOut,
          communicationPreference: customer.communicationPreference
        }
      : null,
    paymentHistory: {
      recentCount: paymentHistory.length,
      successful: successfulPayments,
      failed: paymentHistory.filter((record) => record.status === "FAILED").length,
      successRate:
        paymentHistory.length > 0
          ? successfulPayments / paymentHistory.length
          : null
    },
    recoveryHistory: {
      recentCount: recoveryHistory.length,
      successful: recoveryHistory.filter((record) => record.status === "SUCCESS").length,
      failed: recoveryHistory.filter((record) => record.status === "FAILED").length
    }
  };
}

function parseAIResponse(responseText) {
  let parsed;
  try {
    parsed = JSON.parse(responseText);
  } catch {
    throw new TypeError("Groq returned malformed JSON");
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new TypeError("Groq response must be a JSON object");
  }

  const { diagnosis, recoverable, recoveryProbability, strategy, confidence, reason } =
    parsed;

  if (
    typeof diagnosis !== "string" ||
    !diagnosis.trim() ||
    typeof reason !== "string" ||
    !reason.trim() ||
    typeof recoverable !== "boolean" ||
    typeof recoveryProbability !== "number" ||
    !Number.isFinite(recoveryProbability) ||
    recoveryProbability < 0 ||
    recoveryProbability > 1 ||
    typeof confidence !== "number" ||
    !Number.isFinite(confidence) ||
    confidence < 0 ||
    confidence > 1 ||
    !RECOVERY_STRATEGIES.includes(strategy) ||
    recoverable !== (strategy !== "STOP")
  ) {
    throw new TypeError("Groq response did not match the diagnosis schema");
  }

  return {
    diagnosis: diagnosis.trim(),
    recoverable,
    recoveryProbability,
    strategy,
    confidence,
    reason: reason.trim()
  };
}

async function diagnoseWithAI(context, client = groqClient) {
  if (!client) return null;

  try {
    const completion = await client.chat.completions.create({
      model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
      temperature: 0,
      max_tokens: 500,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            "You diagnose payment failures for a recovery simulation. Return only a JSON object with diagnosis (string), recoverable (boolean), recoveryProbability (number 0..1), strategy (RETRY_NOW, RETRY_LATER, PAYMENT_UPDATE, or STOP), confidence (number 0..1), and reason (string). Use STOP and recoverable=false for ineligible, opted-out, successful, recovered, or exhausted payments. Otherwise recoverable must be true. Never claim an action has already occurred."
        },
        {
          role: "user",
          content: JSON.stringify(context)
        }
      ]
    });

    const responseText = completion.choices?.[0]?.message?.content;
    if (typeof responseText !== "string" || !responseText.trim()) {
      throw new TypeError("Groq returned an empty diagnosis");
    }
    return parseAIResponse(responseText);
  } catch (error) {
    console.warn("Groq diagnosis unavailable; using baseline:", error.code || error.name);
    return null;
  }
}

async function diagnosisPaymentFailure(paymentId, database = prisma, client = groqClient) {
  const payment = await database.payment.findUnique({
    where: { id: paymentId }
  });

  if (!payment) {
    const error = new Error("Payment not found");
    error.statusCode = 404;
    throw error;
  }

  const customer = payment.customerId
    ? await database.customer.findUnique({ where: { id: payment.customerId } })
    : null;
  const context = await buildRecoveryContext(payment, customer, database);
  const eligible =
    ["FAILED", "ABANDONED"].includes(payment.status) &&
    !payment.recovered &&
    payment.retryCount < payment.maxRetries &&
    Boolean(customer) &&
    !customer.optedOut;

  if (eligible && client) {
    const aiDiagnosis = await diagnoseWithAI(context, client);
    if (aiDiagnosis) return { source: "AI", ...aiDiagnosis };
  }

  const baseline = getBaselineRecoveryDecision(payment.failureReason);
  const strategy = eligible ? baseline.action : "STOP";
  return {
    source: "BASELINE",
    diagnosis: eligible
      ? `Deterministic baseline assessment for ${payment.failureReason || "unknown failure"}`
      : "Payment is not eligible for recovery",
    recoverable: eligible && baseline.action !== "STOP",
    recoveryProbability: eligible ? baseline.probability : 0,
    strategy,
    confidence: baseline.confidence,
    reason: eligible ? baseline.reason : "Payment, retry, or customer policy prevents recovery"
  };
}

module.exports = {
  diagnosisPaymentFailure,
  buildRecoveryContext,
  parseAIResponse,
  diagnoseWithAI
};
