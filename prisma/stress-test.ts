import {
  PrismaClient,
  CompanyStatus,
  ScopeType,
  Severity,
  TaskStatus,
} from "@prisma/client";

const prisma = new PrismaClient();

async function runTest(name: string, testFn: () => Promise<void>) {
  try {
    await testFn();
    console.log(`✅ [PASS] ${name}`);
  } catch (e: any) {
    console.error(`❌ [FAIL] ${name}\n   Error: ${e.message}`);
  }
}

async function main() {
  console.log("🧪 Starting Schema Stress Tests...\n");

  // --- SETUP: Create Isolated Tenants ---
  const companyA = await prisma.company.create({
    data: { legalName: "Alpha Corp", status: CompanyStatus.Active },
  });
  const companyB = await prisma.company.create({
    data: { legalName: "Beta LLC", status: CompanyStatus.Active },
  });

  // -------------------------------------------------------------------------
  // TEST 1: Multi-Tenant Uniqueness (@@unique([companyId, email]))
  // -------------------------------------------------------------------------
  await runTest("Multi-Tenant Email Isolation", async () => {
    // 1. Create user in Company A
    await prisma.user.create({
      data: {
        companyId: companyA.id,
        fullName: "Test User",
        email: "test@example.com",
        passwordHash: "hash",
      },
    });

    // 2. Expect FAILURE: Try creating same email in Company A
    let failedAsExpected = false;
    try {
      await prisma.user.create({
        data: {
          companyId: companyA.id,
          fullName: "Clone User",
          email: "test@example.com",
          passwordHash: "hash",
        },
      });
    } catch (err) {
      failedAsExpected = true;
    }
    if (!failedAsExpected)
      throw new Error("Schema allowed duplicate emails in the SAME company.");

    // 3. Expect SUCCESS: Try creating same email in Company B
    await prisma.user.create({
      data: {
        companyId: companyB.id,
        fullName: "Other User",
        email: "test@example.com",
        passwordHash: "hash",
      },
    });
  });

  // -------------------------------------------------------------------------
  // TEST 2: Soft Delete Visibility
  // -------------------------------------------------------------------------
  await runTest("Soft Delete Behavior", async () => {
    const adminA = await prisma.user.findFirst({
      where: { companyId: companyA.id },
    });

    // Create a task
    const task = await prisma.task.create({
      data: {
        companyId: companyA.id,
        title: "Soft Delete Me",
        createdById: adminA!.id,
      },
    });

    // "Soft Delete" it
    await prisma.task.update({
      where: { id: task.id },
      data: { deletedAt: new Date() },
    });

    // Verify it STILL exists if we don't filter
    const rawCount = await prisma.task.count({
      where: { companyId: companyA.id },
    });
    if (rawCount !== 1)
      throw new Error("Prisma deleted the row from the database!");

    // Verify it is hidden if we DO filter
    const activeCount = await prisma.task.count({
      where: { companyId: companyA.id, deletedAt: null },
    });
    if (activeCount !== 0) throw new Error("Soft delete filter failed.");
  });

  // -------------------------------------------------------------------------
  // TEST 3: Polymorphic Dangling Data (The Express Layer Warning)
  // -------------------------------------------------------------------------
  await runTest(
    "Polymorphic Dangling Data (Requires Express Transaction)",
    async () => {
      const adminA = await prisma.user.findFirst({
        where: { companyId: companyA.id },
      });

      const task = await prisma.task.create({
        data: {
          companyId: companyA.id,
          title: "Dangling Task",
          createdById: adminA!.id,
        },
      });

      const comment = await prisma.comment.create({
        data: {
          companyId: companyA.id,
          entityType: "Task",
          entityId: task.id,
          userId: adminA!.id,
          commentText: "Hello",
        },
      });

      // HARD DELETE the task
      await prisma.task.delete({ where: { id: task.id } });

      // Try to find the comment. It SHOULD still exist, proving that Express must handle cleanup.
      const danglingComment = await prisma.comment.findUnique({
        where: { id: comment.id },
      });
      if (!danglingComment) {
        throw new Error(
          "Comment was automatically deleted? (This means you used DB FKs instead of polymorphic fields!)",
        );
      }
    },
  );

  // -------------------------------------------------------------------------
  // TEST 4: Database Cascades (ComplianceRule -> Binding)
  // -------------------------------------------------------------------------
  await runTest("Database Foreign Key Cascades", async () => {
    const rule = await prisma.complianceRule.create({
      data: {
        companyId: companyA.id,
        name: "SLA Rule",
        description: "desc",
        severity: Severity.High,
      },
    });

    await prisma.complianceBinding.create({
      data: {
        ruleId: rule.id,
        scopeType: ScopeType.Company,
        scopeId: companyA.id,
      },
    });

    // Delete the rule
    await prisma.complianceRule.delete({ where: { id: rule.id } });

    // The binding should be automatically wiped by the DB (onDelete: Cascade)
    const bindingCount = await prisma.complianceBinding.count({
      where: { ruleId: rule.id },
    });
    if (bindingCount > 0)
      throw new Error("Cascade delete failed. Binding still exists.");
  });

  console.log("\n🏁 Stress tests completed.");
}

main()
  .catch((e) => console.error(e))
  .finally(async () => await prisma.$disconnect());
