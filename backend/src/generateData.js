const prisma = require("./config/prisma");

const FAILURE_REASONS = [
  "NETWORK_ERROR",
  "TIMEOUT",
  "INSUFFICIENT_FUNDS",
  "BANK_DECLINED",
  "CARD_EXPIRED",
  "AUTHENTICATION_FAILED",
  "LIMIT_EXCEEDED",
  "GATEWAY_TIMEOUT",
  "BANK_SERVER_UNAVAILABLE",
  "INVALID_PAYMENT_DETAILS"
];

const PAYMENT_METHODS = ["CARD", "UPI", "NETBANKING", "WALLET"];
const SEGMENTS = ["PREMIUM", "STANDARD", "BASIC"];

function option(name, fallback) {
  const index = process.argv.indexOf(name);
  if (index === -1) return fallback;
  const value = Number(process.argv[index + 1]);
  if (!Number.isInteger(value) || value < 1 || value > 1000) {
    throw new Error(`${name} must be an integer between 1 and 1000`);
  }
  return value;
}

async function seedDemoData(customerCount = 30, paymentCount = 100) {
  const customers = Array.from({ length: customerCount }, (_, index) => ({
    customerId: `DEMO_CUST_${String(index + 1).padStart(4, "0")}`,
    name: `Demo Customer ${index + 1}`,
    email: `demo.customer.${index + 1}@example.test`,
    segment: SEGMENTS[index % SEGMENTS.length],
    lifetimeValue: ((index + 1) * 1234.56).toFixed(2),
    communicationPreference: index % 2 ? "EMAIL" : "SMS",
    optedOut: index % 17 === 0
  }));
  await prisma.customer.createMany({ data: customers, skipDuplicates: true });
  const savedCustomers = await prisma.customer.findMany({
    where: { customerId: { startsWith: "DEMO_CUST_" } },
    orderBy: { customerId: "asc" }
  });
  if (savedCustomers.length === 0) throw new Error("No demo customers were available");

  const payments = Array.from({ length: paymentCount }, (_, index) => {
    const statusIndex = index % 10;
    const status =
      statusIndex < 5
        ? "SUCCESS"
        : statusIndex < 8
          ? "FAILED"
          : statusIndex === 8
            ? "ABANDONED"
            : "RECOVERED";
    return {
      transactionId: `DEMO_TXN_${String(index + 1).padStart(6, "0")}`,
      customerId: savedCustomers[index % savedCustomers.length].id,
      amount: (19.99 + ((index * 37) % 500)).toFixed(2),
      status,
      failureReason:
        status === "FAILED" || status === "RECOVERED"
          ? FAILURE_REASONS[index % FAILURE_REASONS.length]
          : status === "ABANDONED"
            ? FAILURE_REASONS[(index + 2) % FAILURE_REASONS.length]
            : null,
      paymentMethod: PAYMENT_METHODS[index % PAYMENT_METHODS.length],
      retryCount: status === "FAILED" ? index % 3 : status === "RECOVERED" ? 1 : 0,
      maxRetries: 3,
      recovered: status === "RECOVERED",
      recoveredAmount: status === "RECOVERED" ? (19.99 + ((index * 37) % 500)).toFixed(2) : "0.00"
    };
  });
  await prisma.payment.createMany({ data: payments, skipDuplicates: true });
  console.log(`Seeded demo data: ${customers.length} customers and ${payments.length} payments (existing demo IDs are kept).`);
}

async function resetDemoData() {
  if (
    !process.argv.includes("--reset") ||
    !process.argv.includes("--confirm-reset") ||
    process.env.NODE_ENV === "production"
  ) {
    throw new Error("Reset requires --reset --confirm-reset and is disabled in production");
  }
  await prisma.$transaction(async (tx) => {
    const demoPayments = await tx.payment.findMany({
      where: { transactionId: { startsWith: "DEMO_TXN_" } },
      select: { id: true }
    });
    const paymentIds = demoPayments.map((payment) => payment.id);
    await tx.auditEvent.deleteMany({ where: { paymentId: { in: paymentIds } } });
    await tx.recovery.deleteMany({ where: { paymentId: { in: paymentIds } } });
    await tx.payment.deleteMany({ where: { id: { in: paymentIds } } });
    await tx.customer.deleteMany({
      where: {
        customerId: { startsWith: "DEMO_CUST_" },
        payments: { none: {} }
      }
    });
  });
  console.log("Removed RecoverAI demo records only.");
}

async function main() {
  try {
    if (process.argv.includes("--reset")) {
      await resetDemoData();
    } else {
      await seedDemoData(option("--customers", 30), option("--payments", 100));
    }
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error("Demo data command failed:", error.message);
    process.exitCode = 1;
  });
}

module.exports = { seedDemoData, resetDemoData };
