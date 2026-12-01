require("dotenv").config();

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const { randomUUID } = require("node:crypto");
const prisma = require("./config/prisma");
const {
  PAYMENT_STATUSES,
  RECOVERY_STATUSES,
  PAYMENT_METHODS
} = require("./config/constants");
const { getRevenueMetrics } = require("./services/metricsService");
const { diagnosisPaymentFailure } = require("./services/aiDiagnosis");
const { RecoveryWorkflow } = require("./services/recoveryWorkflow");
const { runBaselineBatch } = require("./services/batchRecovery");
const { createAuditEvent } = require("./repositories/auditRepository");

const app = express();
const allowedOrigins = (process.env.CORS_ALLOWED_ORIGINS || process.env.FRONTEND_URL || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
if (process.env.NODE_ENV !== "production") {
  allowedOrigins.push("http://localhost:5173", "http://localhost:4173");
}

app.disable("x-powered-by");
app.use(helmet());
app.use(
  cors({
    origin(origin, callback) {
      callback(null, !origin || allowedOrigins.includes(origin));
    }
  })
);
app.use(express.json({ limit: "100kb" }));
app.use((req, res, next) => {
  req.requestId = randomUUID();
  next();
});

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 240,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (req, res) =>
    res.status(429).json({ error: "Too many requests", requestId: req.requestId })
});
const mutationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (req, res) =>
    res.status(429).json({ error: "Too many mutations", requestId: req.requestId })
});
const batchLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (req, res) =>
    res.status(429).json({ error: "Batch limit reached", requestId: req.requestId })
});
app.use("/api", apiLimiter);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.statusCode = status;
  }
}

function assertId(value, label) {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(value)) {
    throw new HttpError(400, `Invalid ${label}`);
  }
  return value;
}

function parsePage(query) {
  const page = query.page === undefined ? 1 : Number(query.page);
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  if (!Number.isInteger(page) || page < 1 || page > 100000) {
    throw new HttpError(400, "page must be a positive integer");
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new HttpError(400, "limit must be between 1 and 100");
  }
  return { page, limit, skip: (page - 1) * limit };
}

function toApiValue(value) {
  if (Array.isArray(value)) return value.map(toApiValue);
  if (value && typeof value === "object") {
    if (value instanceof Date) return value.toISOString();
    if (typeof value.toNumber === "function") return value.toNumber();
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !["recoveryLockId", "recoveryLockedAt"].includes(key))
        .map(([key, nested]) => [key, toApiValue(nested)])
    );
  }
  return value;
}

function paginated(data, total, page, limit) {
  return {
    data: toApiValue(data),
    pagination: { page, limit, total, pages: Math.ceil(total / limit) }
  };
}

function paymentFilters(query, forcedStatus) {
  const where = {};
  const status = forcedStatus || query.status;
  if (status) {
    const statuses = String(status).split(",").map((item) => item.trim());
    if (statuses.some((item) => !PAYMENT_STATUSES.includes(item))) {
      throw new HttpError(400, "Invalid payment status filter");
    }
    where.status = statuses.length === 1 ? statuses[0] : { in: statuses };
  }
  if (query.paymentMethod) {
    if (!PAYMENT_METHODS.includes(query.paymentMethod)) {
      throw new HttpError(400, "Invalid payment method filter");
    }
    where.paymentMethod = query.paymentMethod;
  }
  if (query.failureReason) {
    if (typeof query.failureReason !== "string" || query.failureReason.length > 80) {
      throw new HttpError(400, "Invalid failure reason filter");
    }
    where.failureReason = query.failureReason;
  }
  if (query.search) {
    if (typeof query.search !== "string" || query.search.length > 100) {
      throw new HttpError(400, "Search query is too long");
    }
    where.OR = [
      { transactionId: { contains: query.search, mode: "insensitive" } },
      { customer: { customerId: { contains: query.search, mode: "insensitive" } } },
      { customer: { name: { contains: query.search, mode: "insensitive" } } }
    ];
  }
  return where;
}

async function listPayments(req, res, forcedStatus) {
  const { page, limit, skip } = parsePage(req.query);
  const where = paymentFilters(req.query, forcedStatus);
  const sortable = ["createdAt", "amount", "status", "transactionId"];
  const sort = req.query.sort || "createdAt";
  const direction = req.query.direction || "desc";
  if (!sortable.includes(sort) || !["asc", "desc"].includes(direction)) {
    throw new HttpError(400, "Invalid payment sorting");
  }
  const [data, total] = await prisma.$transaction([
    prisma.payment.findMany({
      where,
      skip,
      take: limit,
      include: {
        customer: {
          select: {
            customerId: true,
            name: true,
            segment: true,
            lifetimeValue: true,
            communicationPreference: true,
            optedOut: true
          }
        }
      },
      orderBy: { [sort]: direction }
    }),
    prisma.payment.count({ where })
  ]);
  res.json(paginated(data, total, page, limit));
}

app.get("/api/health", async (req, res, next) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({
      status: "ok",
      database: "connected",
      simulated: true,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    res.status(503).json({
      status: "error",
      database: "disconnected",
      simulated: true,
      requestId: req.requestId
    });
  }
});

app.get("/api/metrics", async (req, res, next) => {
  try {
    res.json(await getRevenueMetrics());
  } catch (error) {
    next(error);
  }
});

app.get("/api/config", (req, res) => {
  res.json({
    version: "1",
    groqConfigured: Boolean(process.env.GROQ_API_KEY),
    model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
    simulated: true
  });
});

app.get("/api/payments", (req, res, next) =>
  listPayments(req, res).catch(next)
);
app.get("/api/payments/failed", (req, res, next) =>
  listPayments(req, res, ["FAILED", "ABANDONED"]).catch(next)
);

app.get("/api/payments/:transactionId", async (req, res, next) => {
  try {
    const transactionId = assertId(req.params.transactionId, "transaction ID");
    const payment = await prisma.payment.findUnique({
      where: { transactionId },
      include: {
        customer: {
          select: {
            id: true,
            customerId: true,
            name: true,
            segment: true,
            lifetimeValue: true,
            communicationPreference: true,
            optedOut: true
          }
        },
        recoveries: { orderBy: { createdAt: "desc" } },
        auditEvents: { orderBy: { timestamp: "desc" } }
      }
    });
    if (!payment) throw new HttpError(404, "Payment not found");
    res.json(toApiValue(payment));
  } catch (error) {
    next(error);
  }
});

app.post("/api/payments/simulate", mutationLimiter, async (req, res, next) => {
  try {
    const { customerId, amount, paymentMethod = "CARD" } = req.body || {};
    assertId(customerId, "customer ID");
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > 1000000) {
      throw new HttpError(400, "amount must be greater than 0 and no more than 1000000");
    }
    if (!PAYMENT_METHODS.includes(paymentMethod)) {
      throw new HttpError(400, "Invalid payment method");
    }
    const customer = await prisma.customer.findUnique({ where: { customerId } });
    if (!customer) throw new HttpError(404, "Customer not found");

    const random = Math.random();
    let status = "SUCCESS";
    let failureReason = null;
    if (random < 0.15) {
      status = "FAILED";
      const failures = [
        "NETWORK_ERROR",
        "TIMEOUT",
        "INSUFFICIENT_FUNDS",
        "BANK_DECLINED"
      ];
      failureReason = failures[Math.floor(Math.random() * failures.length)];
    } else if (random < 0.2) {
      status = "ABANDONED";
    }
    const payment = await prisma.$transaction(async (tx) => {
      const created = await tx.payment.create({
        data: {
          transactionId: `TXN_${randomUUID().replaceAll("-", "").slice(0, 16).toUpperCase()}`,
          customerId: customer.id,
          amount: numericAmount.toFixed(2),
          status,
          failureReason,
          paymentMethod,
          retryCount: 0,
          maxRetries: 3
        },
        include: {
          customer: {
            select: {
              customerId: true,
              name: true,
              segment: true,
              lifetimeValue: true,
              communicationPreference: true,
              optedOut: true
            }
          }
        }
      });
      await createAuditEvent({
        paymentId: created.id,
        eventType: "PAYMENT_SIMULATED",
        description: `Simulated payment created with status ${status}`,
        metadata: { simulated: true, failureReason },
        agent: "SIMULATOR"
      }, tx);
      return created;
    });
    res.status(201).json(toApiValue(payment));
  } catch (error) {
    next(error);
  }
});

app.post("/api/ai/diagnose/:transactionId", mutationLimiter, async (req, res, next) => {
  try {
    const transactionId = assertId(req.params.transactionId, "transaction ID");
    const payment = await prisma.payment.findUnique({ where: { transactionId } });
    if (!payment) throw new HttpError(404, "Payment not found");
    const diagnosis = await diagnosisPaymentFailure(payment.id);
    await createAuditEvent({
      paymentId: payment.id,
      eventType: "DIAGNOSIS",
      description: `${diagnosis.source} diagnosis requested`,
      metadata: {
        source: diagnosis.source,
        strategy: diagnosis.strategy,
        probability: diagnosis.recoveryProbability
      },
      agent: diagnosis.source
    });
    res.json({ transactionId, ...diagnosis, simulated: true });
  } catch (error) {
    next(error);
  }
});

app.post("/api/agent/recover/:transactionId", mutationLimiter, async (req, res, next) => {
  try {
    const transactionId = assertId(req.params.transactionId, "transaction ID");
    const token = req.get("Idempotency-Key");
    if (token && (token.length > 100 || !/^[a-zA-Z0-9_-]+$/.test(token))) {
      throw new HttpError(400, "Invalid Idempotency-Key");
    }
    const payment = await prisma.payment.findUnique({ where: { transactionId } });
    if (!payment) throw new HttpError(404, "Payment not found");
    const result = await new RecoveryWorkflow().execute(payment.id, token);
    res.json({
      transactionId,
      workflow: result.outcome || (result.duplicate ? "duplicate" : result.error),
      recovery: result.recovery,
      duplicate: Boolean(result.duplicate),
      simulated: true
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/customers", async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePage(req.query);
    const where = {};
    if (req.query.search) {
      if (typeof req.query.search !== "string" || req.query.search.length > 100) {
        throw new HttpError(400, "Search query is too long");
      }
      where.OR = [
        { customerId: { contains: req.query.search, mode: "insensitive" } },
        { name: { contains: req.query.search, mode: "insensitive" } }
      ];
    }
    if (req.query.segment) where.segment = String(req.query.segment).slice(0, 50);
    if (req.query.optedOut !== undefined) {
      if (!["true", "false"].includes(req.query.optedOut)) {
        throw new HttpError(400, "optedOut must be true or false");
      }
      where.optedOut = req.query.optedOut === "true";
    }
    const [customers, total] = await prisma.$transaction([
      prisma.customer.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          customerId: true,
          name: true,
          segment: true,
          lifetimeValue: true,
          communicationPreference: true,
          optedOut: true,
          createdAt: true,
          _count: { select: { payments: true, recoveries: true } }
        }
      }),
      prisma.customer.count({ where })
    ]);
    const customerIds = customers.map((customer) => customer.id);
    const paymentStats = customerIds.length
      ? await prisma.payment.groupBy({
          by: ["customerId", "status"],
          where: { customerId: { in: customerIds } },
          _count: { _all: true }
        })
      : [];
    const statsByCustomer = {};
    for (const stat of paymentStats) {
      if (!stat.customerId) continue;
      statsByCustomer[stat.customerId] ||= {
        successful: 0,
        failed: 0,
        abandoned: 0,
        recovered: 0
      };
      if (stat.status === "SUCCESS") {
        statsByCustomer[stat.customerId].successful += stat._count._all;
      } else if (stat.status === "FAILED") {
        statsByCustomer[stat.customerId].failed += stat._count._all;
      } else if (stat.status === "ABANDONED") {
        statsByCustomer[stat.customerId].abandoned += stat._count._all;
      } else if (stat.status === "RECOVERED") {
        statsByCustomer[stat.customerId].recovered += stat._count._all;
      }
    }
    res.json(
      paginated(
        customers.map((customer) => ({
          ...customer,
          paymentStats: statsByCustomer[customer.id] || {
            successful: 0,
            failed: 0,
            abandoned: 0,
            recovered: 0
          }
        })),
        total,
        page,
        limit
      )
    );
  } catch (error) {
    next(error);
  }
});

app.get("/api/customers/:customerId/payments", async (req, res, next) => {
  try {
    const customerId = assertId(req.params.customerId, "customer ID");
    const { page, limit, skip } = parsePage(req.query);
    const customer = await prisma.customer.findUnique({ where: { customerId } });
    if (!customer) throw new HttpError(404, "Customer not found");
    const [payments, total] = await prisma.$transaction([
      prisma.payment.findMany({
        where: { customerId: customer.id },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit
      }),
      prisma.payment.count({ where: { customerId: customer.id } })
    ]);
    res.json({
      customerId,
      ...paginated(payments, total, page, limit)
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/customers/:customerId/activity", async (req, res, next) => {
  try {
    const customerId = assertId(req.params.customerId, "customer ID");
    const { page, limit, skip } = parsePage(req.query);
    const customer = await prisma.customer.findUnique({
      where: { customerId },
      select: { id: true }
    });
    if (!customer) throw new HttpError(404, "Customer not found");
    const where = { payment: { customerId: customer.id } };
    const [events, total] = await prisma.$transaction([
      prisma.auditEvent.findMany({
        where,
        skip,
        take: limit,
        orderBy: { timestamp: "desc" },
        include: { payment: { select: { transactionId: true } } }
      }),
      prisma.auditEvent.count({ where })
    ]);
    res.json(paginated(events, total, page, limit));
  } catch (error) {
    next(error);
  }
});

app.get("/api/customers/:customerId", async (req, res, next) => {
  try {
    const customerId = assertId(req.params.customerId, "customer ID");
    const customer = await prisma.customer.findUnique({
      where: { customerId },
      select: {
        id: true,
        customerId: true,
        name: true,
        segment: true,
        lifetimeValue: true,
        communicationPreference: true,
        optedOut: true,
        createdAt: true,
        payments: { orderBy: { createdAt: "desc" }, take: 100 },
        recoveries: { orderBy: { createdAt: "desc" }, take: 100 }
      }
    });
    if (!customer) throw new HttpError(404, "Customer not found");
    res.json(toApiValue(customer));
  } catch (error) {
    next(error);
  }
});

app.get("/api/recoveries", async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePage(req.query);
    const where = {};
    if (req.query.status) {
      if (!RECOVERY_STATUSES.includes(req.query.status)) {
        throw new HttpError(400, "Invalid recovery status filter");
      }
      where.status = req.query.status;
    }
    const [recoveries, total] = await prisma.$transaction([
      prisma.recovery.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        include: {
          payment: { select: { transactionId: true, amount: true, status: true } },
          customer: { select: { customerId: true, name: true } }
        }
      }),
      prisma.recovery.count({ where })
    ]);
    res.json(paginated(recoveries, total, page, limit));
  } catch (error) {
    next(error);
  }
});

app.get("/api/activity", async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePage(req.query);
    const where = {};
    if (req.query.eventType) where.eventType = String(req.query.eventType).slice(0, 60);
    if (req.query.agent) where.agent = String(req.query.agent).slice(0, 60);
    if (req.query.transactionId) {
      const payment = await prisma.payment.findUnique({
        where: { transactionId: assertId(req.query.transactionId, "transaction ID") },
        select: { id: true }
      });
      where.paymentId = payment?.id || "__missing_payment__";
    }
    if (req.query.from || req.query.to) {
      const timestamp = {};
      if (req.query.from) {
        const from = new Date(`${req.query.from}T00:00:00.000Z`);
        if (Number.isNaN(from.getTime())) throw new HttpError(400, "Invalid from date");
        timestamp.gte = from;
      }
      if (req.query.to) {
        const to = new Date(`${req.query.to}T23:59:59.999Z`);
        if (Number.isNaN(to.getTime())) throw new HttpError(400, "Invalid to date");
        timestamp.lte = to;
      }
      where.timestamp = timestamp;
    }
    const [events, total] = await prisma.$transaction([
      prisma.auditEvent.findMany({
        where,
        skip,
        take: limit,
        orderBy: { timestamp: "desc" },
        include: { payment: { select: { transactionId: true } } }
      }),
      prisma.auditEvent.count({ where })
    ]);
    res.json(paginated(events, total, page, limit));
  } catch (error) {
    next(error);
  }
});

app.post("/api/batch/recover", batchLimiter, async (req, res, next) => {
  try {
    const limit = req.body?.limit === undefined ? 25 : Number(req.body.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new HttpError(400, "limit must be between 1 and 50");
    }
    res.json(await runBaselineBatch(limit));
  } catch (error) {
    next(error);
  }
});

app.use((req, res) => {
  res.status(404).json({ error: "Not found", requestId: req.requestId });
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const status = Number.isInteger(error.statusCode)
    ? error.statusCode
    : Number.isInteger(error.status) && error.status >= 400 && error.status < 500
      ? error.status
      : 500;
  if (status >= 500) {
    console.error("API request failed", {
      requestId: req.requestId,
      code: error.code || error.name
    });
  }
  res.status(status).json({
    error:
      status >= 500
        ? "Internal server error"
        : error.type === "entity.parse.failed"
          ? "Invalid JSON request body"
          : error.message,
    requestId: req.requestId
  });
});

const PORT = Number(process.env.PORT) || 5000;

async function startServer() {
  await prisma.$connect();
  return new Promise((resolve) => {
    const server = app.listen(PORT, "0.0.0.0", () => {
      console.log(`RecoverAI API listening on port ${PORT}`);
      resolve(server);
    });
    const shutdown = async (signal) => {
      console.log(`Received ${signal}; shutting down`);
      server.close(async () => {
        await prisma.$disconnect();
        process.exit(0);
      });
    };
    process.once("SIGINT", () => shutdown("SIGINT"));
    process.once("SIGTERM", () => shutdown("SIGTERM"));
  });
}

if (require.main === module) {
  startServer().catch(async (error) => {
    console.error("Backend startup failed", error.code || error.name);
    await prisma.$disconnect();
    process.exitCode = 1;
  });
}

module.exports = { app, startServer, toApiValue };
