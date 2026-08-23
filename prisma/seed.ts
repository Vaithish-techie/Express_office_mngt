import {
  PrismaClient,
  CompanyStatus,
  ScopeType,
  TaskStatus,
  TaskPriority,
  Severity,
  AuditAction,
  RoleTemplateOrigin,
  BillingCycle,
  SubscriptionStatus,
} from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("🌱 Starting database seed with Platform Layer...");

  // 1. PLATFORM LAYER: Create a Plan and a Super-Admin
  const proPlan = await prisma.plan.create({
    data: {
      name: "Pro Tier",
      maxBranches: 5,
      maxUsers: 50,
      maxActiveProcessTemplates: 10,
      auditLogRetentionDays: 90,
      allowsIntegrations: true,
    },
  });

  const platformAdmin = await prisma.platformAdminUser.create({
    data: {
      email: "admin@owms-platform.com",
      fullName: "Super Admin Sarah",
      passwordHash: "dummy-hash",
    },
  });
  console.log(
    `🌐 Created Platform Plan: ${proPlan.name} & Admin: ${platformAdmin.fullName}`,
  );

  // 2. TENANT LAYER: Create Company and attach Subscription
  const company = await prisma.company.create({
    data: {
      legalName: "Acme Corporation",
      status: CompanyStatus.Active,
    },
  });

  const subscription = await prisma.subscription.create({
    data: {
      companyId: company.id,
      planId: proPlan.id,
      billingCycle: BillingCycle.Monthly,
      status: SubscriptionStatus.Active,
      currentPeriodEnd: new Date(
        new Date().setMonth(new Date().getMonth() + 1),
      ), // 1 month from now
    },
  });
  console.log(
    `🏢 Created Company: ${company.legalName} on ${proPlan.name} plan`,
  );

  // 3. Create Support Access for the Admin to enter the Company
  await prisma.platformSupportAccess.create({
    data: {
      adminUserId: platformAdmin.id,
      companyId: company.id,
      reason: "Initial setup and onboarding assistance.",
      expiresAt: new Date(new Date().getTime() + 24 * 60 * 60 * 1000), // 24 hours from now
      actionLog: [{ action: "Access Granted", time: new Date().toISOString() }],
    },
  });

  // 4. Create Platform Permissions
  const permTaskCreate = await prisma.permission.create({
    data: { slug: "task.create", module: "Tasks", description: "Create tasks" },
  });
  const permRoleManage = await prisma.permission.create({
    data: { slug: "role.manage", module: "Roles", description: "Manage roles" },
  });

  // 5. Create Users (The standard company hierarchy)
  const passwordHash = "dummy-hashed-password-123";

  const ceo = await prisma.user.create({
    data: {
      companyId: company.id,
      fullName: "Alice Johnson (CEO)",
      email: "alice@acme.com",
      passwordHash,
    },
  });

  const manager = await prisma.user.create({
    data: {
      companyId: company.id,
      fullName: "Bob Smith (Engineering Manager)",
      email: "bob@acme.com",
      passwordHash,
      managerUserId: ceo.id,
    },
  });

  const employee = await prisma.user.create({
    data: {
      companyId: company.id,
      fullName: "Charlie Davis (Developer)",
      email: "charlie@acme.com",
      passwordHash,
      managerUserId: manager.id,
    },
  });
  console.log(`👥 Created Users and Reporting Hierarchy`);

  // 6. Org Hierarchy & Tasks (Keeping it brief for testing)
  const hq = await prisma.branch.create({
    data: { companyId: company.id, name: "New York HQ" },
  });
  const engTeam = await prisma.team.create({
    data: { branchId: hq.id, name: "Backend Engineering" },
  });
  const projectAlpha = await prisma.project.create({
    data: {
      teamId: engTeam.id,
      name: "Project Alpha Migration",
      createdById: manager.id,
    },
  });

  const task = await prisma.task.create({
    data: {
      companyId: company.id,
      projectId: projectAlpha.id,
      title: "Setup NestJS App",
      status: TaskStatus.Active,
      priority: TaskPriority.High,
      assignedToId: employee.id,
      createdById: manager.id,
    },
  });

  console.log("✅ Seeding complete!");
}

main()
  .catch((e) => {
    console.error("❌ Seeding failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
