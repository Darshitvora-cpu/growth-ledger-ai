import { prisma } from '@/lib/prisma';
import { recordAuditLog } from '@/lib/audit';
import {
  CANONICAL_COA_CODES,
  ensureAccountByCode,
  postBalancedJournal,
} from '@/lib/accounting';
import { rupeesToPaise } from '@/lib/format';
import { getFinancialReportsForShop } from '@/lib/services/reports';

export class PmsError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export async function listEmployeesForShop(shopId: string) {
  const employees = await prisma.staffEmployee.findMany({
    where: { shopId },
    orderBy: [{ isActive: 'desc' }, { fullName: 'asc' }],
    include: {
      payments: {
        where: { status: 'POSTED' },
        orderBy: { paymentDate: 'desc' },
      },
    },
  });

  return employees.map((e) => {
    let totalPaidPaise = 0n;
    let totalAdvancePaise = 0n;
    let totalRecoveredPaise = 0n;
    for (const p of e.payments) {
      if (p.paymentType === 'ADVANCE') {
        totalAdvancePaise += p.amountPaise;
      } else {
        totalPaidPaise += p.amountPaise;
        totalRecoveredPaise += p.recoveredAdvancePaise;
      }
    }
    const pendingAdvancePaise = totalAdvancePaise - totalRecoveredPaise;
    return {
      id: e.id,
      employeeCode: e.employeeCode,
      fullName: e.fullName,
      designation: e.designation,
      department: e.department,
      joiningDate: e.joiningDate.toISOString().slice(0, 10),
      monthlySalaryPaise: e.monthlySalaryPaise.toString(),
      paymentFrequency: e.paymentFrequency,
      isActive: e.isActive,
      totalPaidPaise: totalPaidPaise.toString(),
      pendingAdvancePaise: (pendingAdvancePaise > 0n ? pendingAdvancePaise : 0n).toString(),
    };
  });
}

export async function createEmployeeForShop(input: {
  shopId: string;
  actorUserId: string;
  employeeCode: string;
  fullName: string;
  designation: string;
  department?: string;
  monthlySalary: string | number;
  paymentFrequency?: string;
}) {
  const monthlySalaryPaise = rupeesToPaise(input.monthlySalary);
  if (monthlySalaryPaise < 0n) {
    throw new PmsError('Monthly salary cannot be negative.');
  }
  const existing = await prisma.staffEmployee.findFirst({
    where: { shopId: input.shopId, employeeCode: input.employeeCode.trim() },
  });
  if (existing) {
    throw new PmsError(`Employee code "${input.employeeCode}" already exists.`);
  }

  const emp = await prisma.staffEmployee.create({
    data: {
      shopId: input.shopId,
      employeeCode: input.employeeCode.trim(),
      fullName: input.fullName.trim(),
      designation: input.designation.trim(),
      department: (input.department ?? 'Operations').trim(),
      monthlySalaryPaise,
      paymentFrequency: input.paymentFrequency ?? 'MONTHLY',
    },
  });

  await recordAuditLog({
    shopId: input.shopId,
    actorUserId: input.actorUserId,
    action: 'PMS_EMPLOYEE_CREATED',
    entityType: 'StaffEmployee',
    entityId: emp.id,
    details: { employeeCode: emp.employeeCode, fullName: emp.fullName },
  });

  return emp;
}

export async function postStaffPaymentForShop(input: {
  shopId: string;
  actorUserId: string;
  employeeId: string;
  paymentType: 'SALARY' | 'ADVANCE' | 'REIMBURSEMENT' | 'INCENTIVE' | 'OVERTIME';
  amount: string | number;
  recoveredAdvance?: string | number;
  paymentMethod: 'CASH' | 'BANK';
  paymentDate?: string;
  notes?: string;
}) {
  const amountPaise = rupeesToPaise(input.amount);
  if (amountPaise <= 0n) {
    throw new PmsError('Payment amount must be greater than zero.');
  }
  const recoveredAdvancePaise = input.recoveredAdvance
    ? rupeesToPaise(input.recoveredAdvance)
    : 0n;
  if (recoveredAdvancePaise < 0n || recoveredAdvancePaise > amountPaise) {
    throw new PmsError('Recovered advance must be between 0 and payment amount.');
  }

  const payDate = input.paymentDate ? new Date(`${input.paymentDate}T00:00:00.000Z`) : new Date();

  return prisma.$transaction(async (tx) => {
    const emp = await tx.staffEmployee.findFirst({
      where: { id: input.employeeId, shopId: input.shopId },
    });
    if (!emp) {
      throw new PmsError('Employee not found.', 404);
    }

    const cashOrBankCode =
      input.paymentMethod === 'CASH' ? CANONICAL_COA_CODES.CASH : CANONICAL_COA_CODES.BANK;
    const cashOrBankAcc = await ensureAccountByCode(tx, input.shopId, cashOrBankCode);
    const expenseAcc = await ensureAccountByCode(
      tx,
      input.shopId,
      CANONICAL_COA_CODES.OPERATING_EXPENSES
    );

    const netCashOutPaise = amountPaise - recoveredAdvancePaise;
    const lines =
      netCashOutPaise > 0n
        ? [
            { accountId: expenseAcc.id, debitPaise: netCashOutPaise, creditPaise: 0n },
            { accountId: cashOrBankAcc.id, debitPaise: 0n, creditPaise: netCashOutPaise },
          ]
        : [
            { accountId: expenseAcc.id, debitPaise: amountPaise, creditPaise: 0n },
            { accountId: cashOrBankAcc.id, debitPaise: 0n, creditPaise: amountPaise },
          ];

    const journal = await postBalancedJournal(tx, {
      shopId: input.shopId,
      entryDate: payDate,
      sourceType: 'EXPENSE',
      sourceId: `staff-${emp.id}-${Date.now()}`,
      description: `${input.paymentType} to ${emp.fullName} (${emp.employeeCode})`,
      createdByUserId: input.actorUserId,
      lines,
    });

    const payment = await tx.staffPayment.create({
      data: {
        shopId: input.shopId,
        employeeId: emp.id,
        paymentType: input.paymentType,
        amountPaise,
        recoveredAdvancePaise,
        paymentMethod: input.paymentMethod,
        paymentDate: payDate,
        notes: input.notes?.trim() || null,
        journalEntryId: journal.id,
      },
    });

    await recordAuditLog(
      {
        shopId: input.shopId,
        actorUserId: input.actorUserId,
        action: 'PMS_STAFF_PAYMENT_POSTED',
        entityType: 'StaffPayment',
        entityId: payment.id,
        details: {
          employeeId: emp.id,
          paymentType: input.paymentType,
          amountPaise: amountPaise.toString(),
          recoveredAdvancePaise: recoveredAdvancePaise.toString(),
        },
      },
      tx
    );

    return payment;
  });
}

export async function upsertExpenseBudgetForShop(input: {
  shopId: string;
  actorUserId: string;
  month: string;
  category: string;
  budgetAmount: string | number;
  alertThresholdPct?: number;
}) {
  const budgetPaise = rupeesToPaise(input.budgetAmount);
  if (budgetPaise <= 0n) {
    throw new PmsError('Budget amount must be greater than zero.');
  }
  const threshold = input.alertThresholdPct ?? 80;

  const budget = await prisma.expenseBudget.upsert({
    where: {
      shopId_month_category: {
        shopId: input.shopId,
        month: input.month.trim(),
        category: input.category.trim(),
      },
    },
    update: { budgetPaise, alertThresholdPct: threshold },
    create: {
      shopId: input.shopId,
      month: input.month.trim(),
      category: input.category.trim(),
      budgetPaise,
      alertThresholdPct: threshold,
    },
  });

  await recordAuditLog({
    shopId: input.shopId,
    actorUserId: input.actorUserId,
    action: 'PMS_BUDGET_SAVED',
    entityType: 'ExpenseBudget',
    entityId: budget.id,
    details: { month: budget.month, category: budget.category, budgetPaise: budgetPaise.toString() },
  });

  return budget;
}

export async function getPmsOverviewForShop(params: {
  shopId: string;
  period?: string;
  from?: string;
  to?: string;
}) {
  const report = await getFinancialReportsForShop(params);
  const currentMonth = new Date().toISOString().slice(0, 7);

  const [budgets, staffPayments] = await Promise.all([
    prisma.expenseBudget.findMany({
      where: { shopId: params.shopId, month: currentMonth },
      orderBy: { category: 'asc' },
    }),
    prisma.staffPayment.findMany({
      where: { shopId: params.shopId, status: 'POSTED' },
      orderBy: { paymentDate: 'desc' },
      take: 50,
      include: { employee: { select: { fullName: true, employeeCode: true } } },
    }),
  ]);

  const actualByCategory = new Map<string, bigint>();
  for (const row of report.expenseBreakdown) {
    actualByCategory.set(
      row.category.toLowerCase(),
      (actualByCategory.get(row.category.toLowerCase()) ?? 0n) + BigInt(row.amountPaise)
    );
  }

  let staffTotalPaise = 0n;
  for (const sp of staffPayments) {
    if (sp.paymentType !== 'ADVANCE') {
      staffTotalPaise += sp.amountPaise - sp.recoveredAdvancePaise;
    }
  }

  const budgetAlerts = budgets.map((b) => {
    const actual = actualByCategory.get(b.category.toLowerCase()) ?? 0n;
    const pct = b.budgetPaise > 0n ? Number((actual * 100n) / b.budgetPaise) : 0;
    const status =
      pct >= 100 ? 'EXCEEDED' : pct >= 90 ? 'CRITICAL_90' : pct >= b.alertThresholdPct ? 'WARNING_80' : 'OK';
    return {
      id: b.id,
      month: b.month,
      category: b.category,
      budgetPaise: b.budgetPaise.toString(),
      actualPaise: actual.toString(),
      utilizationPct: pct,
      status,
    };
  });

  return {
    range: report.range,
    kpis: {
      revenuePaise: report.profitAndLoss.netSalesPaise,
      cogsPaise: report.profitAndLoss.cogsPaise,
      grossProfitPaise: report.profitAndLoss.grossProfitPaise,
      operatingExpensesPaise: report.profitAndLoss.operatingExpensesPaise,
      staffExpensesPaise: staffTotalPaise.toString(),
      netProfitPaise: report.profitAndLoss.netProfitPaise,
    },
    expenseBreakdown: report.expenseBreakdown,
    budgetAlerts,
    recentStaffPayments: staffPayments.map((sp) => ({
      id: sp.id,
      employeeName: sp.employee.fullName,
      employeeCode: sp.employee.employeeCode,
      paymentType: sp.paymentType,
      amountPaise: sp.amountPaise.toString(),
      recoveredAdvancePaise: sp.recoveredAdvancePaise.toString(),
      paymentMethod: sp.paymentMethod,
      paymentDate: sp.paymentDate.toISOString().slice(0, 10),
    })),
  };
}
