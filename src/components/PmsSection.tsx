'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, DollarSign, Plus, TrendingUp, Users } from 'lucide-react';
import { formatINR } from '@/lib/format';
import { hasPermission } from '@/lib/permissions';
import ExpensesSection from '@/components/ExpensesSection';

interface PmsOverviewDto {
  range: { period: string; label: string; from: string; to: string };
  kpis: {
    revenuePaise: string;
    cogsPaise: string;
    grossProfitPaise: string;
    operatingExpensesPaise: string;
    staffExpensesPaise: string;
    netProfitPaise: string;
  };
  expenseBreakdown: Array<{ category: string; classification: string; amountPaise: string }>;
  budgetAlerts: Array<{
    id: string;
    month: string;
    category: string;
    budgetPaise: string;
    actualPaise: string;
    utilizationPct: number;
    status: string;
  }>;
  recentStaffPayments: Array<{
    id: string;
    employeeName: string;
    employeeCode: string;
    paymentType: string;
    amountPaise: string;
    recoveredAdvancePaise: string;
    paymentMethod: string;
    paymentDate: string;
  }>;
}

interface EmployeeDto {
  id: string;
  employeeCode: string;
  fullName: string;
  designation: string;
  department: string;
  monthlySalaryPaise: string;
  totalPaidPaise: string;
  pendingAdvancePaise: string;
  isActive: boolean;
}

type PmsSubTab =
  | 'dashboard'
  | 'drivers'
  | 'staff'
  | 'budgets'
  | 'analysis'
  | 'reports'
  | 'advisor'
  | 'settings';

export default function PmsSection({
  shopId,
  role,
  onDataChanged,
  onOpenAssistant,
}: {
  shopId: string;
  role: string;
  onDataChanged?: () => void;
  onOpenAssistant?: () => void;
}) {
  const canView = hasPermission(role, 'REPORTS_PROFIT_READ');
  const canWrite = hasPermission(role, 'AI_EXPENSE_CONFIRM');

  const [subTab, setSubTab] = useState<PmsSubTab>('dashboard');
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly'>('monthly');
  const [overview, setOverview] = useState<PmsOverviewDto | null>(null);
  const [employees, setEmployees] = useState<EmployeeDto[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Employee form
  const [empCode, setEmpCode] = useState('');
  const [empName, setEmpName] = useState('');
  const [empDesig, setEmpDesig] = useState('');
  const [empSalary, setEmpSalary] = useState('');

  // Staff payment form
  const [payEmpId, setPayEmpId] = useState('');
  const [payType, setPayType] = useState<'SALARY' | 'ADVANCE' | 'REIMBURSEMENT' | 'INCENTIVE' | 'OVERTIME'>('SALARY');
  const [payAmt, setPayAmt] = useState('');
  const [payMethod, setPayMethod] = useState<'CASH' | 'BANK'>('CASH');

  // Budget form
  const [bCategory, setBCategory] = useState('Rent');
  const [bAmount, setBAmount] = useState('');

  const loadPms = useCallback(async () => {
    if (!canView) return;
    try {
      const [ovRes, empRes] = await Promise.all([
        fetch(`/api/pms/overview?period=${period}`, { cache: 'no-store' }),
        fetch('/api/pms/employees', { cache: 'no-store' }),
      ]);
      if (ovRes.ok) setOverview(await ovRes.json());
      if (empRes.ok) {
        const d = await empRes.json();
        setEmployees(d.employees ?? []);
        if (!payEmpId && d.employees?.[0]?.id) setPayEmpId(d.employees[0].id);
      }
    } catch {
      // ignore transient errors
    }
  }, [canView, period, payEmpId]);

  useEffect(() => {
    loadPms();
  }, [shopId, loadPms]);

  if (!canView) {
    return (
      <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-500">
        Profit Management System (PMS) is restricted to Owner, Manager, and Accountant roles.
      </div>
    );
  }

  async function handleAddEmployee(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/pms/employees', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeCode: empCode,
          fullName: empName,
          designation: empDesig,
          monthlySalary: empSalary,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to add employee');
        return;
      }
      setNotice(`Added employee ${empName}.`);
      setEmpCode('');
      setEmpName('');
      setEmpDesig('');
      setEmpSalary('');
      await loadPms();
    } finally {
      setBusy(false);
    }
  }

  async function handlePostStaffPayment(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/pms/staff-payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeId: payEmpId,
          paymentType: payType,
          amount: payAmt,
          paymentMethod: payMethod,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to post staff payment');
        return;
      }
      setNotice(`Posted ${payType} payment.`);
      setPayAmt('');
      await loadPms();
      onDataChanged?.();
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveBudget(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/pms/budgets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: bCategory,
          budgetAmount: bAmount,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to save budget');
        return;
      }
      setNotice(`Saved monthly budget for ${bCategory}.`);
      setBAmount('');
      await loadPms();
    } finally {
      setBusy(false);
    }
  }

  const subTabs: Array<{ id: PmsSubTab; label: string }> = [
    { id: 'dashboard', label: 'PMS Dashboard' },
    { id: 'drivers', label: 'Expense Drivers' },
    { id: 'staff', label: 'Staff Expenses' },
    { id: 'budgets', label: 'Expense Budgets' },
    { id: 'analysis', label: 'Profit Analysis' },
    { id: 'reports', label: 'Expense Reports' },
    { id: 'advisor', label: 'AI Profit Advisor' },
    { id: 'settings', label: 'PMS Settings' },
  ];

  return (
    <section className="space-y-4 text-xs">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <DollarSign className="w-4 h-4 text-emerald-600" />
            <h2 className="text-sm font-bold">Profit Management System (PMS)</h2>
          </div>
          <div className="flex flex-wrap gap-1">
            {(['daily', 'weekly', 'monthly', 'quarterly', 'yearly'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={`px-2.5 py-1 rounded border capitalize font-semibold ${
                  period === p
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {subTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3 py-1.5 rounded-lg font-semibold border ${
                subTab === t.id
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {error && <div className="p-2.5 rounded bg-red-50 text-red-700 font-semibold">{error}</div>}
        {notice && <div className="p-2.5 rounded bg-emerald-50 text-emerald-800 font-semibold">{notice}</div>}
      </div>

      {subTab === 'dashboard' && overview && (
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
          {[
            { label: 'Total Revenue', val: formatINR(BigInt(overview.kpis.revenuePaise)) },
            { label: 'Cost of Goods Sold', val: formatINR(BigInt(overview.kpis.cogsPaise)) },
            { label: 'Gross Profit', val: formatINR(BigInt(overview.kpis.grossProfitPaise)) },
            { label: 'Operating Expenses', val: formatINR(BigInt(overview.kpis.operatingExpensesPaise)) },
            { label: 'Staff Expenses', val: formatINR(BigInt(overview.kpis.staffExpensesPaise)) },
            { label: 'Net Profit', val: formatINR(BigInt(overview.kpis.netProfitPaise)) },
          ].map((c) => (
            <div key={c.label} className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <p className="text-slate-500 dark:text-slate-400">{c.label}</p>
              <p className="text-base font-bold font-mono tabular-nums mt-1">{c.val}</p>
            </div>
          ))}
        </div>
      )}

      {subTab === 'drivers' && (
        <ExpensesSection shopId={shopId} role={role} onAuditRefresh={() => { loadPms(); onDataChanged?.(); }} />
      )}

      {subTab === 'staff' && (
        <div className="space-y-4">
          {canWrite && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <form onSubmit={handleAddEmployee} className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
                <h3 className="font-bold flex items-center gap-1.5"><Users className="w-4 h-4 text-blue-600" /> Add Employee</h3>
                <div className="grid grid-cols-2 gap-2">
                  <input required placeholder="Code (e.g. EMP-01)" value={empCode} onChange={(e) => setEmpCode(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded px-2.5 py-1.5 bg-white dark:bg-slate-800" />
                  <input required placeholder="Full Name" value={empName} onChange={(e) => setEmpName(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded px-2.5 py-1.5 bg-white dark:bg-slate-800" />
                  <input required placeholder="Designation" value={empDesig} onChange={(e) => setEmpDesig(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded px-2.5 py-1.5 bg-white dark:bg-slate-800" />
                  <input required inputMode="decimal" placeholder="Monthly Salary ₹" value={empSalary} onChange={(e) => setEmpSalary(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded px-2.5 py-1.5 bg-white dark:bg-slate-800" />
                </div>
                <button type="submit" disabled={busy} className="px-3 py-1.5 rounded bg-blue-600 text-white font-semibold inline-flex items-center gap-1">
                  <Plus className="w-3.5 h-3.5" /> Save Employee
                </button>
              </form>

              <form onSubmit={handlePostStaffPayment} className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
                <h3 className="font-bold">Process Salary / Advance</h3>
                <div className="grid grid-cols-2 gap-2">
                  <select required value={payEmpId} onChange={(e) => setPayEmpId(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded px-2.5 py-1.5 bg-white dark:bg-slate-800">
                    <option value="">Select Employee...</option>
                    {employees.map((em) => (
                      <option key={em.id} value={em.id}>{em.fullName} ({em.employeeCode})</option>
                    ))}
                  </select>
                  <select value={payType} onChange={(e) => setPayType(e.target.value as typeof payType)} className="border border-slate-300 dark:border-slate-700 rounded px-2.5 py-1.5 bg-white dark:bg-slate-800">
                    <option value="SALARY">SALARY</option>
                    <option value="ADVANCE">ADVANCE</option>
                    <option value="REIMBURSEMENT">REIMBURSEMENT</option>
                    <option value="INCENTIVE">INCENTIVE</option>
                    <option value="OVERTIME">OVERTIME</option>
                  </select>
                  <input required inputMode="decimal" placeholder="Amount ₹" value={payAmt} onChange={(e) => setPayAmt(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded px-2.5 py-1.5 bg-white dark:bg-slate-800" />
                  <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as 'CASH' | 'BANK')} className="border border-slate-300 dark:border-slate-700 rounded px-2.5 py-1.5 bg-white dark:bg-slate-800">
                    <option value="CASH">Cash (1001)</option>
                    <option value="BANK">Bank / UPI (1010)</option>
                  </select>
                </div>
                <button type="submit" disabled={busy || !payEmpId} className="px-3 py-1.5 rounded bg-emerald-600 text-white font-semibold">
                  Post Staff Payment
                </button>
              </form>
            </div>
          )}

          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
            <h3 className="font-bold mb-2">Employees ({employees.length})</h3>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-1.5 pr-3">Employee</th>
                  <th className="py-1.5 pr-3">Designation</th>
                  <th className="py-1.5 pr-3 text-right">Monthly Salary</th>
                  <th className="py-1.5 text-right">Total Paid</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {employees.map((em) => (
                  <tr key={em.id}>
                    <td className="py-1.5 pr-3 font-semibold">{em.fullName} ({em.employeeCode})</td>
                    <td className="py-1.5 pr-3">{em.designation}</td>
                    <td className="py-1.5 pr-3 text-right font-mono">{formatINR(BigInt(em.monthlySalaryPaise))}</td>
                    <td className="py-1.5 text-right font-mono">{formatINR(BigInt(em.totalPaidPaise))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'budgets' && (
        <div className="space-y-4">
          {canWrite && (
            <form onSubmit={handleSaveBudget} className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap gap-2 items-end">
              <input required placeholder="Category (e.g. Rent)" value={bCategory} onChange={(e) => setBCategory(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded px-2.5 py-1.5 bg-white dark:bg-slate-800" />
              <input required inputMode="decimal" placeholder="Monthly Budget ₹" value={bAmount} onChange={(e) => setBAmount(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded px-2.5 py-1.5 bg-white dark:bg-slate-800" />
              <button type="submit" disabled={busy} className="px-3 py-1.5 rounded bg-blue-600 text-white font-semibold">Save Budget</button>
            </form>
          )}
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
            <h3 className="font-bold">Monthly Budget vs Actual Alerts</h3>
            {(overview?.budgetAlerts ?? []).length === 0 ? (
              <p className="text-slate-500">No budgets configured for this month yet.</p>
            ) : (
              overview!.budgetAlerts.map((b) => (
                <div key={b.id} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                  <span className="font-semibold">{b.category} ({b.utilizationPct}%)</span>
                  <span className="font-mono">
                    {formatINR(BigInt(b.actualPaise))} / {formatINR(BigInt(b.budgetPaise))} • <strong>{b.status}</strong>
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {(subTab === 'analysis' || subTab === 'reports') && overview && (
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
          <h3 className="font-bold flex items-center gap-1.5"><TrendingUp className="w-4 h-4 text-blue-600" /> Expense Breakdown ({overview.range.label})</h3>
          {overview.expenseBreakdown.length === 0 ? (
            <p className="text-slate-500">No expenses posted in this period.</p>
          ) : (
            overview.expenseBreakdown.map((eb) => (
              <div key={eb.category} className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                <span>{eb.category} ({eb.classification})</span>
                <span className="font-mono font-semibold">{formatINR(BigInt(eb.amountPaise))}</span>
              </div>
            ))
          )}
        </div>
      )}

      {subTab === 'advisor' && (
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
          <h3 className="font-bold">AI Profit Advisor</h3>
          <p className="text-slate-600 dark:text-slate-300">
            Use the AI Assistant to ask profit, expense, and budget questions in any supported language (e.g. &ldquo;Aaj ₹500 electricity bill pay kiya&rdquo;, &ldquo;Mera aaj ka net profit kitna hai?&rdquo;).
          </p>
          {onOpenAssistant && (
            <button type="button" onClick={onOpenAssistant} className="px-3 py-1.5 rounded bg-blue-600 text-white font-semibold">
              Open AI Assistant →
            </button>
          )}
        </div>
      )}

      {subTab === 'settings' && (
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
          <h3 className="font-bold flex items-center gap-1.5"><BarChart3 className="w-4 h-4 text-blue-600" /> PMS Configuration</h3>
          <p className="text-slate-600 dark:text-slate-300">
            Budget alerts trigger at 80%, 90%, and 100% utilization without creating accounting entries. All staff and operating expenses post atomically to the 17-account Double-Entry GL.
          </p>
        </div>
      )}
    </section>
  );
}
