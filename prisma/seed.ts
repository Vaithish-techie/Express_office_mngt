import {
  PrismaClient,
  CompanyStatus,
  ScopeType,
  TaskStatus,
  TaskPriority,
  Severity,
  AuditAction,
  RoleTemplateOrigin,
} from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("🌱 Starting database seed for MVP...");

  // 1. Create Company
  const company = await prisma.company.create({
    data: {
      legalName: "Acme Corporation",
      status: CompanyStatus.Active,
    },
  });
  console.log(`🏢 Created Company: ${company.legalName}`);

  // 2. Create Platform Permissions
  const permTaskCreate = await prisma.permission.create({
    data: { slug: "task.create", module: "Tasks", description: "Create tasks" },
  });
  const permRoleManage = await prisma.permission.create({
    data: { slug: "role.manage", module: "Roles", description: "Manage roles" },
  });

  // 3. Create Users
  const passwordHash = "dummy-hashed-password-123"; // In production, use bcrypt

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
      managerUserId: ceo.id, // Bob reports to Alice
    },
  });

  const employee = await prisma.user.create({
    data: {
      companyId: company.id,
      fullName: "Charlie Davis (Developer)",
      email: "charlie@acme.com",
      passwordHash,
      managerUserId: manager.id, // Charlie reports to Bob
    },
  });
  console.log(`👥 Created Users and Reporting Hierarchy`);

  // 4. Create Role Template, Role, and Assign to Manager
  const roleTemplate = await prisma.roleTemplate.create({
    data: {
      origin: RoleTemplateOrigin.platform_predefined,
      label: "Project Manager Template",
      defaultPermissions: {
        create: [
          { permissionId: permTaskCreate.id },
          { permissionId: permRoleManage.id },
        ],
      },
    },
  });

  const pmRole = await prisma.role.create({
    data: {
      companyId: company.id,
      roleTemplateId: roleTemplate.id,
      label: "Engineering Project Manager",
      permissions: {
        create: [{ permissionId: permTaskCreate.id }],
      },
    },
  });

  await prisma.roleAssignment.create({
    data: {
      userId: manager.id,
      roleId: pmRole.id,
      scopeType: ScopeType.Company,
      scopeId: company.id,
      grantedById: ceo.id,
    },
  });

  // 5. Create Org Hierarchy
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

  // 6. Create Tasks & Subtasks
  const task = await prisma.task.create({
    data: {
      companyId: company.id,
      projectId: projectAlpha.id,
      title: "Setup Express Server",
      description: "Initialize Express and configure Prisma client.",
      status: TaskStatus.Active,
      priority: TaskPriority.High,
      assignedToId: employee.id,
      createdById: manager.id,
      subtasks: {
        create: [
          {
            title: "Install dependencies",
            companyId: company.id,
            createdById: manager.id,
          },
          {
            title: "Write error handling middleware",
            companyId: company.id,
            createdById: manager.id,
          },
        ],
      },
    },
  });

  // 7. Cross-Cutting (Comment & Audit Log with companyId included)
  await prisma.comment.create({
    data: {
      companyId: company.id,
      entityType: "Task",
      entityId: task.id,
      userId: manager.id,
      commentText:
        "Charlie, let me know if you need help with the Prisma setup.",
    },
  });

  await prisma.auditLog.create({
    data: {
      companyId: company.id,
      entityType: "Task",
      entityId: task.id,
      action: AuditAction.CREATE,
      performedById: manager.id,
      newValue: { title: "Setup Express Server", assignedToId: employee.id },
    },
  });

  // 8. Compliance
  const rule = await prisma.complianceRule.create({
    data: {
      companyId: company.id,
      name: "Task SLA Violation",
      description: "Tasks must not remain in draft for more than 48 hours.",
      severity: Severity.Medium,
    },
  });

  await prisma.complianceViolation.create({
    data: {
      companyId: company.id,
      ruleId: rule.id,
      entityType: "Task",
      entityId: task.id,
      severity: Severity.Medium,
      reportedById: manager.id,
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
