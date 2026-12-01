const { randomUUID } = require("node:crypto");
const { StateGraph, START, END } = require("@langchain/langgraph");
const prisma = require("../config/prisma");
const { diagnosisPaymentFailure } = require("./aiDiagnosis");
const {
  validateRecoveryConstraints,
  calculateExpectedRecoveryValue
} = require("./recoveryBaseline");
const { createAuditEvent } = require("../repositories/auditRepository");
const { RECOVERY_STRATEGIES } = require("../config/constants");

class RecoveryWorkflow {
  constructor({ database = prisma, diagnose = diagnosisPaymentFailure } = {}) {
    this.prisma = database;
    this.diagnose = diagnose;
    this.graph = this.buildGraph();
  }

  buildGraph() {
    const graph = new StateGraph({
      channels: {
        paymentId: {},
        payment: {},
        customer: {},
        diagnosisData: {},
        strategy: {},
        policyCheckResult: {},
        actionResult: {},
        outcome: {},
        recovery: {},
        error: {},
        idempotencyKey: {},
        lockId: {}
      }
    });

    graph.addNode("load_context", this.nodeContext.bind(this));
    graph.addNode("run_diagnosis", this.nodeDiagnosis.bind(this));
    graph.addNode("select_strategy", this.nodeStrategy.bind(this));
    graph.addNode("check_policy", this.nodePolicyCheck.bind(this));
    graph.addNode("execute_action", this.nodeAction.bind(this));
    graph.addNode("record_outcome", this.nodeOutcome.bind(this));
    graph.addNode("persist_result", this.nodePersist.bind(this));
    graph.addEdge(START, "load_context");
    graph.addEdge("load_context", "run_diagnosis");
    graph.addEdge("run_diagnosis", "select_strategy");
    graph.addEdge("select_strategy", "check_policy");
    graph.addConditionalEdges(
      "check_policy",
      (state) => (state.policyCheckResult?.allowed ? "execute_action" : "persist_result"),
      { execute_action: "execute_action", persist_result: "persist_result" }
    );
    graph.addEdge("execute_action", "record_outcome");
    graph.addEdge("record_outcome", "persist_result");
    graph.addEdge("persist_result", END);
    return graph.compile();
  }

  async nodeContext(state) {
    const payment = await this.prisma.payment.findUnique({
      where: { id: state.paymentId }
    });
    if (!payment) return { ...state, error: "Payment not found" };
    const customer = payment.customerId
      ? await this.prisma.customer.findUnique({ where: { id: payment.customerId } })
      : null;

    await createAuditEvent({
      paymentId: payment.id,
      eventType: "RECOVERY_STARTED",
      description: `Simulated recovery workflow initiated for ${payment.transactionId}`,
      metadata: { simulated: true },
      agent: "WORKFLOW"
    }, this.prisma);
    return { ...state, payment, customer };
  }

  async nodeDiagnosis(state) {
    if (state.error) return state;
    try {
      const diagnosis = await this.diagnose(state.payment.id);
      await createAuditEvent({
        paymentId: state.payment.id,
        eventType: "DIAGNOSIS",
        description: `${diagnosis.source} diagnosis completed`,
        metadata: {
          source: diagnosis.source,
          strategy: diagnosis.strategy,
          probability: diagnosis.recoveryProbability,
          confidence: diagnosis.confidence
        },
        agent: diagnosis.source
      }, this.prisma);
      return { ...state, diagnosisData: diagnosis };
    } catch {
      return { ...state, error: "Diagnosis could not be completed" };
    }
  }

  async nodeStrategy(state) {
    if (state.error || !state.diagnosisData) return state;
    const strategy = {
      selectedAction: state.diagnosisData.strategy,
      probability: state.diagnosisData.recoveryProbability,
      confidence: state.diagnosisData.confidence,
      expectedRecoveryValue: calculateExpectedRecoveryValue(
        state.payment,
        state.diagnosisData.recoveryProbability
      ),
      reasoning: state.diagnosisData.reason
    };
    await createAuditEvent({
      paymentId: state.payment.id,
      eventType: "STRATEGY_SELECTED",
      description: `Selected simulated strategy: ${strategy.selectedAction}`,
      metadata: { ...strategy, simulated: true },
      agent: "STRATEGY_ENGINE"
    }, this.prisma);
    return { ...state, strategy };
  }

  async nodePolicyCheck(state) {
    if (state.error || !state.strategy) return state;
    const constraints = validateRecoveryConstraints(state.payment, state.customer);
    if (!RECOVERY_STRATEGIES.includes(state.strategy.selectedAction)) {
      constraints.push("Diagnosis returned an unsupported strategy");
    }
    if (
      !Number.isFinite(state.strategy.confidence) ||
      state.strategy.confidence < 0.5
    ) {
      constraints.push("Diagnosis confidence is below the 0.5 policy threshold");
    }
    const policyCheckResult = {
      allowed: constraints.length === 0,
      constraints,
      reason: constraints[0] || null
    };
    await createAuditEvent({
      paymentId: state.payment.id,
      eventType: "POLICY_CHECK",
      description: policyCheckResult.allowed
        ? "Recovery policy check passed"
        : "Recovery policy rejected the action",
      metadata: policyCheckResult,
      agent: "POLICY_ENGINE"
    }, this.prisma);
    return { ...state, policyCheckResult };
  }

  async nodeAction(state) {
    if (state.error || !state.policyCheckResult?.allowed) return state;
    const strategy = state.strategy.selectedAction;
    let actionResult;
    if (strategy === "RETRY_NOW") {
      const success = Math.random() < state.strategy.probability;
      actionResult = {
        strategy,
        status: success ? "SUCCESS" : "FAILED",
        simulated: true,
        description: success
          ? "Simulated retry succeeded"
          : "Simulated retry failed"
      };
    } else if (strategy === "RETRY_LATER") {
      actionResult = {
        strategy,
        status: "SCHEDULED",
        simulated: true,
        retryScheduledAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        description: "Retry time recorded; no background scheduler is configured"
      };
    } else if (strategy === "PAYMENT_UPDATE") {
      actionResult = {
        strategy,
        status: "PENDING_UPDATE",
        simulated: true,
        description: "Payment update action recorded; no customer notification was sent"
      };
    } else {
      actionResult = {
        strategy,
        status: "STOPPED",
        simulated: true,
        description: "Recovery stopped by the selected strategy"
      };
    }
    await createAuditEvent({
      paymentId: state.payment.id,
      eventType: "RECOVERY_ACTION",
      description: actionResult.description,
      metadata: actionResult,
      agent: "ACTION_ENGINE"
    }, this.prisma);
    return { ...state, actionResult };
  }

  async nodeOutcome(state) {
    if (state.error || !state.actionResult) return state;
    const recovered = state.actionResult.status === "SUCCESS";
    const outcome = {
      selectedStrategy: state.strategy.selectedAction,
      diagnosisSource: state.diagnosisData.source,
      recoveryProbability: state.strategy.probability,
      confidence: state.strategy.confidence,
      expectedRecoveryValue: state.strategy.expectedRecoveryValue,
      actionStatus: state.actionResult.status,
      recoveredAmount: recovered ? Number(state.payment.amount) : 0,
      finalPaymentStatus: recovered ? "RECOVERED" : state.payment.status,
      simulated: true
    };
    return { ...state, outcome };
  }

  async nodePersist(state) {
    if (!state.payment) return state;
    if (state.error) {
      await createAuditEvent({
        paymentId: state.payment.id,
        eventType: "RECOVERY_ERROR",
        description: state.error,
        metadata: { simulated: true },
        agent: "WORKFLOW",
        result: "FAILED"
      }, this.prisma);
      return state;
    }

    const outcome = state.outcome;
    const action = state.actionResult;
    const status = !state.policyCheckResult?.allowed
      ? "REJECTED"
      : action?.status === "SUCCESS"
        ? "SUCCESS"
        : action?.status === "SCHEDULED"
          ? "SCHEDULED"
          : action?.status === "STOPPED"
            ? "STOPPED"
            : action?.status === "PENDING_UPDATE"
              ? "PENDING"
              : "FAILED";

    const recovery = await this.prisma.$transaction(async (tx) => {
      if (action) {
        const paymentUpdate = {
          retryScheduledAt:
            action.status === "SCHEDULED"
              ? new Date(action.retryScheduledAt)
              : state.payment.retryScheduledAt
        };
        if (action.strategy === "RETRY_NOW") {
          paymentUpdate.retryCount = { increment: 1 };
        }
        if (action.status === "SUCCESS") {
          paymentUpdate.status = "RECOVERED";
          paymentUpdate.recovered = true;
          paymentUpdate.recoveredAmount = state.payment.amount;
        }
        await tx.payment.update({ where: { id: state.payment.id }, data: paymentUpdate });
      }

      const created = await tx.recovery.create({
        data: {
          idempotencyKey: state.idempotencyKey,
          paymentId: state.payment.id,
          customerId: state.customer?.id || null,
          diagnosis: state.diagnosisData?.diagnosis || state.error,
          recoveryProbability: state.strategy?.probability ?? 0,
          confidence: state.strategy?.confidence ?? 0,
          expectedRecoveryValue: state.strategy?.expectedRecoveryValue ?? 0,
          recommendedAction: state.strategy?.selectedAction || "STOP",
          actualAction: action?.strategy || null,
          status,
          recoveredAmount: outcome?.recoveredAmount || 0,
          retryCount: state.payment.retryCount + (action?.strategy === "RETRY_NOW" ? 1 : 0),
          reason:
            state.policyCheckResult?.reason ||
            state.diagnosisData?.reason ||
            state.error
        }
      });

      if (outcome) {
        await tx.auditEvent.create({
          data: {
            paymentId: state.payment.id,
            eventType: "RECOVERY_OUTCOME",
            description: `Simulated recovery outcome: ${outcome.actionStatus}`,
            metadata: outcome,
            agent: "OUTCOME_ENGINE",
            result: outcome.actionStatus
          }
        });
      }
      return created;
    });
    return { ...state, recovery };
  }

  async execute(paymentId, idempotencyToken) {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment) {
      const error = new Error("Payment not found");
      error.statusCode = 404;
      throw error;
    }

    const idempotencyKey = `${paymentId}:${idempotencyToken || payment.retryCount}`;
    const previous = await this.prisma.recovery.findUnique({
      where: { idempotencyKey }
    });
    if (previous) return { duplicate: true, recovery: previous };

    const lockId = randomUUID();
    const staleLockBefore = new Date(Date.now() - 15 * 60 * 1000);
    const claim = await this.prisma.payment.updateMany({
      where: {
        id: paymentId,
        status: { in: ["FAILED", "ABANDONED"] },
        recovered: false,
        retryCount: { lt: payment.maxRetries },
        OR: [
          { recoveryLockId: null },
          { recoveryLockedAt: { lt: staleLockBefore } }
        ]
      },
      data: { recoveryLockId: lockId, recoveryLockedAt: new Date() }
    });
    if (claim.count !== 1) {
      const error = new Error("Payment is not eligible or recovery is already in progress");
      error.statusCode = 409;
      throw error;
    }

    try {
      const result = await this.graph.invoke({
        paymentId,
        idempotencyKey,
        lockId
      });
      return result;
    } catch (error) {
      try {
        await createAuditEvent({
          paymentId,
          eventType: "RECOVERY_ERROR",
          description: "Recovery workflow failed before completion",
          metadata: { simulated: true },
          agent: "WORKFLOW",
          result: "FAILED"
        }, this.prisma);
      } catch (auditError) {
        console.error("Could not record recovery workflow failure", auditError.code || auditError.name);
      }
      throw error;
    } finally {
      await this.prisma.payment.updateMany({
        where: { id: paymentId, recoveryLockId: lockId },
        data: { recoveryLockId: null, recoveryLockedAt: null }
      });
    }
  }
}

module.exports = { RecoveryWorkflow };
