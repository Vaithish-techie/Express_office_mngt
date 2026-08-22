// prisma/stress-test.ts
//
// Run with: npx tsx prisma/stress-test.ts
//
// This is NOT a load-testing tool (that comes later, once Express routes
// exist). This is a "does my schema actually enforce what I think it
// enforces" test — it deliberately tries to break rules and checks the
// database says no in the right places.

import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();

let passed = 0;
let failed = 0;

async function check(
  name: string,
  expectFailure: boolean,
  run: () => Promise<any>,
) {
  try {
    await run();
    if (expectFailure) {
      console.log(
        `❌ FAIL — "${name}" should have been rejected by the DB, but it succeeded.`,
      );
      failed++;
    } else {
      console.log(`✅ PASS — "${name}"`);
      passed++;
    }
  } catch (e: any) {
    if (expectFailure) {
      console.log(
        `✅ PASS — "${name}" correctly rejected (${e.code ?? e.name}: ${e.message.split("\n")[0]})`,
      );
      passed++;
    } else {
      console.log(
        `❌ FAIL — "${name}" should have succeeded, but threw: ${e.message.split("\n")[0]}`,
      );
      failed++;
    }
  }
}

async function main() {
  const company = await prisma.company.findFirst();
  if (!company)
    throw new Error(
      "Run your seed script first — no company found in the database at all.",
    );

  const project = await prisma.project.findFirst({
    where: { team: { branch: { companyId: company.id } } },
  });
  const owner = await prisma.user.findFirst({
    where: { companyId: company.id },
  });
  const rule = await prisma.complianceRule.findFirst({
    where: { companyId: company.id },
  });
  if (!project || !owner || !rule) {
    throw new Error(
      `Found company "${company.legalName}" but it's missing a Project, User, or ComplianceRule — ` +
        `check your seed script created all of these under the same company.`,
    );
  }
  console.log(`Running stress test against company: "${company.legalName}"\n`);

  console.log("\n--- 1. VOLUME TEST: bulk insert, timed ---");
  const start = Date.now();
  const bulkTasks = Array.from({ length: 300 }, (_, i) => ({
    companyId: company.id,
    projectId: project.id,
    title: `Stress task #${i}`,
    createdById: owner.id,
    status: "Draft" as const,
  }));
  await prisma.task.createMany({ data: bulkTasks });
  const ms = Date.now() - start;
  console.log(
    `✅ Inserted 300 tasks in ${ms}ms (${(ms / 300).toFixed(1)}ms/row average)`,
  );

  console.log("\n--- 2. UNIQUE CONSTRAINT TESTS ---");
  await check("duplicate email in SAME company should fail", true, () =>
    prisma.user.create({
      data: {
        companyId: company.id,
        fullName: "Dup",
        email: owner.email,
        passwordHash: "x",
      },
    }),
  );

  const otherCompany = await prisma.company.create({
    data: { legalName: "Stress Test Co #2" },
  });
  await check("same email in DIFFERENT company should succeed", false, () =>
    prisma.user.create({
      data: {
        companyId: otherCompany.id,
        fullName: "Different Co User",
        email: owner.email,
        passwordHash: "x",
      },
    }),
  );

  await check(
    "duplicate ComplianceBinding (same rule+scope) should fail",
    true,
    async () => {
      await prisma.complianceBinding.create({
        data: { ruleId: rule.id, scopeType: "Project", scopeId: project.id },
      });
      await prisma.complianceBinding.create({
        data: { ruleId: rule.id, scopeType: "Project", scopeId: project.id },
      });
    },
  );

  console.log("\n--- 3. FOREIGN KEY TESTS ---");
  await check(
    "creating a Task with a companyId that doesn't exist should fail",
    true,
    () =>
      prisma.task.create({
        data: {
          companyId: "not-a-real-company-id",
          title: "Ghost task",
          createdById: owner.id,
        },
      }),
  );

  console.log(
    "\n--- 4. DELETE / CASCADE BEHAVIOR (informational — tells you current behavior, not pass/fail) ---",
  );
  try {
    await prisma.company.delete({ where: { id: otherCompany.id } });
    console.log(
      "ℹ️  Deleting a Company with related Users SUCCEEDED — cascade delete is happening. Confirm that's what you want.",
    );
  } catch (e: any) {
    console.log(
      `ℹ️  Deleting a Company with related Users was BLOCKED (${e.code}) — Prisma defaults to Restrict. You must delete/reassign children first, or add onDelete: Cascade explicitly if you want auto-delete.`,
    );
  }

  console.log("\n--- 5. CONCURRENCY TEST: 20 simultaneous writes ---");
  const concurrentStart = Date.now();
  const results = await Promise.allSettled(
    Array.from({ length: 20 }, (_, i) =>
      prisma.comment.create({
        data: {
          companyId: company.id,
          entityType: "Task",
          entityId: bulkTasks[0].title,
          userId: owner.id,
          commentText: `Concurrent comment ${i}`,
        },
      }),
    ),
  );
  const succeeded = results.filter((r) => r.status === "fulfilled").length;
  console.log(
    `✅ ${succeeded}/20 concurrent writes succeeded in ${Date.now() - concurrentStart}ms (all should succeed — comments have no unique constraint against each other)`,
  );

  console.log("\n--- CLEANUP ---");
  await prisma.task.deleteMany({
    where: { title: { startsWith: "Stress task #" } },
  });
  await prisma.comment.deleteMany({
    where: { commentText: { startsWith: "Concurrent comment" } },
  });
  console.log("Removed stress-test rows, kept your real seed data intact.");

  console.log(
    `\n==================== ${passed} passed, ${failed} failed ====================\n`,
  );
}

main()
  .catch((e) => console.error("Stress test crashed:", e))
  .finally(() => prisma.$disconnect());
