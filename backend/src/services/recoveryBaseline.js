// Rule-based deterministic recovery baseline
// This is Day 2 functionality - pure rule-based, no AI

const recoveryRules = {
  NETWORK_ERROR: {
    action: "RETRY_NOW",
    probability: 0.85,
    reason: "Network errors are typically transient"
  },
  TIMEOUT: {
    action: "RETRY_NOW",
    probability: 0.8,
    reason: "Timeout errors often resolve on retry"
  },
  INSUFFICIENT_FUNDS: {
    action: "RETRY_LATER",
    probability: 0.4,
    reason: "Customer may have funds available later"
  },
  BANK_DECLINED: {
    action: "RETRY_LATER",
    probability: 0.3,
    reason: "Bank may accept retry after some time"
  },
  CARD_EXPIRED: {
    action: "PAYMENT_UPDATE",
    probability: 0.65,
    reason: "Customer needs to update payment method"
  },
  AUTHENTICATION_FAILED: {
    action: "RETRY_LATER",
    probability: 0.35,
    reason: "Customer may successfully authenticate later"
  },
  LIMIT_EXCEEDED: {
    action: "PAYMENT_UPDATE",
    probability: 0.5,
    reason: "Customer needs to update payment method or increase limit"
  },
  GATEWAY_TIMEOUT: {
    action: "RETRY_NOW",
    probability: 0.75,
    reason: "Gateway timeouts are often transient"
  },
  BANK_SERVER_UNAVAILABLE: {
    action: "RETRY_NOW",
    probability: 0.7,
    reason: "Bank server will likely be available soon"
  },
  INVALID_PAYMENT_DETAILS: {
    action: "PAYMENT_UPDATE",
    probability: 0.45,
    reason: "Customer needs to update payment details"
  }
};

function getBaselineRecoveryDecision(failureReason) {
  const rule =
    typeof failureReason === "string" && Object.hasOwn(recoveryRules, failureReason)
      ? recoveryRules[failureReason]
      : null;

  if (!rule) {
    return {
      action: "STOP",
      probability: 0,
      confidence: 1.0,
      reason: "Unknown failure reason - cannot recommend recovery"
    };
  }

  return {
    action: rule.action,
    probability: rule.probability,
    confidence: 0.95, // High confidence in deterministic rules
    reason: rule.reason
  };
}

function validateRecoveryConstraints(payment, customer) {
  const violations = [];

  if (!payment) {
    return ["Payment not found"];
  }

  if (!["FAILED", "ABANDONED"].includes(payment.status)) {
    violations.push(`Payment status ${payment.status} is not eligible for recovery`);
  }

  if (!customer) {
    violations.push("Customer record is unavailable");
  } else if (customer.optedOut) {
    violations.push("Customer has opted out of recovery");
  }

  if (payment.recovered || payment.status === "RECOVERED") {
    violations.push("Payment already recovered");
  }

  if (
    !Number.isInteger(payment.retryCount) ||
    !Number.isInteger(payment.maxRetries) ||
    payment.retryCount < 0 ||
    payment.maxRetries < 0
  ) {
    violations.push("Invalid retry limit configuration");
  } else if (payment.retryCount >= payment.maxRetries) {
    violations.push("Maximum retry limit reached");
  }

  if (!payment.failureReason) {
    violations.push("No failure reason recorded");
  }

  const amount = Number(payment.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    violations.push("Payment amount must be greater than zero");
  }

  return violations;
}

function calculateExpectedRecoveryValue(payment, probability) {
  const amount = Number(payment?.amount);
  if (!Number.isFinite(amount) || !Number.isFinite(probability) || probability < 0 || probability > 1) {
    throw new TypeError("Payment amount and probability must be valid");
  }
  return Math.round(amount * probability * 100) / 100;
}

module.exports = {
  getBaselineRecoveryDecision,
  validateRecoveryConstraints,
  calculateExpectedRecoveryValue
};
