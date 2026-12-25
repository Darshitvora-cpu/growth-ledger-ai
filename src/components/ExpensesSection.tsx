'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, RotateCcw, Search, Wallet } from 'lucide-react';
import { formatINR, paiseToRupeesInput } from '@/lib/format';
import { hasPermission } from '@/lib/permissions';
import { EXPENSE_CLASSIFICATIONS } from '@/lib/validation';

interface ExpenseDto {
  id: string;
  voucherNumber: string;
  expenseDate: string;
  classification: string;
  category: string;
  vendorName: string | null;
  referenceNo: string | null;
  description: string | null;
  amountPaise: string;
  gstPaise: string;
  itcRecoverable: boolean;
  totalPaise: string;
  paymentMethod: 'CASH' | 'BANK' | 'PAYABLE';
  status: string;
}

interface ExpensesSummaryDto {
  postedCount: number;
  operatingExpensePaise: string;
  financeCostPaise: string;
  nonPnlOutflowPaise: string;
  inputGstItcPaise: string;
}

export default function ExpensesSection({
  shopId,
  role,
  onAuditRefresh,
}: {
  shopId: string;
  role: string;
  onAuditRefresh?: () => void;
}) {
  const canView = hasPermission(role, 'REPORTS_PROFIT_READ');
  const canWrite = hasPermission(role, 'AI_EXPENSE_CONFIRM');

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('ALL');
  const [categories, setCategories] = useState<Array<{ name: string; classification: string }>>([]);
  const [expenses, setExpenses] = useState<ExpenseDto[]>([]);
  const [summary, setSummary] = useState<ExpensesSummaryDto>({
    postedCount: 0,
    operatingExpensePaise: '0',
    financeCostPaise: '0',
    nonPnlOutflowPaise: '0',
    inputGstItcPaise: '0',
  });

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<ExpenseDto | null>(null);
  const [fClass, setFClass] = useState('OPERATING_EXPENSE');
  const [fCategory, setFCategory] = useState('Rent');
  const [fDate, setFDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [fAmount, setFAmount] = useState('');
  const [fGst, setFGst] = useState('0');
  const [fMethod, setFMethod] = useState<'CASH' | 'BANK' | 'PAYABLE'>('CASH');
  const [fVendor, setFVendor] = useState('');
  const [fRef, setFRef] = useState('');
  const [fDesc, setFDesc] = useState('');
  const [fReason, setFReason] = useState('');

  const loadData = useCallback(async () => {
    if (!canView) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('q', search.trim());
      if (classFilter !== 'ALL') qs.set('classification', classFilter);
      const res = await fetch(`/api/expenses?${qs.toString()}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) setError(data.error || 'Could not load expenses.');
      else {
        setExpenses(data.expenses ?? []);
        setCategories(data.categories ?? []);
        if (data.summary) setSummary(data.summary);
      }
    } finally {
      setLoading(false);
    }
  }, [canView, search, classFilter]);

  useEffect(() => {
    const t = setTimeout(loadData, 150);
    return () => clearTimeout(t);
  }, [shopId, loadData]);

  function openNew() {
    setError('');
    setNotice('');
    setEditing(null);
    setFClass('OPERATING_EXPENSE');
    setFCategory('Rent');
    setFDate(new Date().toISOString().slice(0, 10));
    setFAmount('');
    setFGst('0');
    setFMethod('CASH');
    setFVendor('');
    setFRef('');
    setFDesc('');
    setFReason('');
    setShowForm(true);
  }

  function openEdit(ex: ExpenseDto) {
    setError('');
    setNotice('');
    setEditing(ex);
    setFClass(ex.classification);
    setFCategory(ex.category);
    setFDate(ex.expenseDate);
    setFAmount(paiseToRupeesInput(ex.amountPaise));
    setFGst(paiseToRupeesInput(ex.gstPaise));
    setFMethod(ex.paymentMethod);
    setFVendor(ex.vendorName ?? '');
    setFRef(ex.referenceNo ?? '');
    setFDesc(ex.description ?? '');
    setFReason('Corrected expense voucher');
    setShowForm(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const payload = {
        classification: fClass,
        category: fCategory,
        expenseDate: fDate,
        amount: fAmount,
        gstAmount: fGst || '0',
        paymentMethod: fMethod,
        vendorName: fVendor,
        referenceNo: fRef,
        description: fDesc,
        ...(editing
          ? { reason: fReason || 'Updated expense' }
          : { idempotencyKey: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}` }),
      };
      const res = await fetch(editing ? `/api/expenses/${editing.id}` : '/api/expenses', {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not save expense.');
        return;
      }
      setShowForm(false);
      setEditing(null);
      setNotice(
        editing
          ? `Replaced expense with ${data.expense.voucherNumber}.`
          : `Posted ${data.expense.voucherNumber} (${formatINR(BigInt(data.expense.totalPaise))}).`
      );
      await loadData();
      onAuditRefresh?.();
    } finally {
      setBusy(false);
    }
  }

  async function handleReverse(ex: ExpenseDto) {
    const reason = window.prompt(`Reason to reverse ${ex.voucherNumber}?`);
    if (!reason || reason.trim().length < 3) return;
    setError('');
    setBusy(true);
    try {
      const res = await fetch(`/api/expenses/${ex.id}/reverse`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: reason.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not reverse expense.');
        return;
      }
      setNotice(`Reversed ${ex.voucherNumber}.`);
      await loadData();
      onAuditRefresh?.();
    } finally {
      setBusy(false);
    }
  }

  if (!canView) return null;

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Wallet className="w-4 h-4 text-blue-600" />
          <h2 className="text-sm font-bold">Expenses &amp; Cash Outflows</h2>
        </div>
        {canWrite && (
          <button
            type="button"
            onClick={openNew}
            className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Record Expense</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3 text-xs">
        <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Operating (5100)</p>
          <p className="text-base font-bold tabular-nums">{formatINR(BigInt(summary.operatingExpensePaise))}</p>
        </div>
        <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Finance Cost (5300)</p>
          <p className="text-base font-bold tabular-nums">{formatINR(BigInt(summary.financeCostPaise))}</p>
        </div>
        <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Non-P&amp;L Outflows</p>
          <p className="text-base font-bold tabular-nums">{formatINR(BigInt(summary.nonPnlOutflowPaise))}</p>
        </div>
        <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800">
          <p className="text-[11px] text-green-700">Input GST (1300)</p>
          <p className="text-base font-bold text-green-800 tabular-nums">{formatINR(BigInt(summary.inputGstItcPaise))}</p>
        </div>
      </div>

      {error && <div className="mb-3 p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">{error}</div>}
      {notice && <div className="mb-3 p-2.5 rounded-lg bg-green-50 border border-green-200 text-xs text-green-800">{notice}</div>}

      {showForm && canWrite && (
        <form onSubmit={handleSave} className="mb-4 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <select value={fClass} onChange={(e) => setFClass(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900">
              {EXPENSE_CLASSIFICATIONS.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <input list="exp-cats" required placeholder="Category" value={fCategory} onChange={(e) => setFCategory(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900" />
            <datalist id="exp-cats">{categories.map((c) => <option key={c.name} value={c.name} />)}</datalist>
            <input type="date" required value={fDate} onChange={(e) => setFDate(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900" />
            <input type="text" inputMode="decimal" required placeholder="Amount ex-GST ₹" value={fAmount} onChange={(e) => setFAmount(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900" />
            <input type="text" inputMode="decimal" placeholder="GST ₹ (optional)" value={fGst} onChange={(e) => setFGst(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900" />
            <select value={fMethod} onChange={(e) => setFMethod(e.target.value as 'CASH' | 'BANK' | 'PAYABLE')} className="border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900">
              <option value="CASH">Cash (1001)</option>
              <option value="BANK">Bank / UPI (1010)</option>
              <option value="PAYABLE">Payable (2001)</option>
            </select>
            <input type="text" placeholder="Vendor (optional)" value={fVendor} onChange={(e) => setFVendor(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900" />
            <input type="text" placeholder="Ref / Bill No" value={fRef} onChange={(e) => setFRef(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900" />
            <input type="text" placeholder="Description" value={fDesc} onChange={(e) => setFDesc(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900" />
          </div>
          {editing && (
            <input type="text" required placeholder="Reason for replacing voucher" value={fReason} onChange={(e) => setFReason(e.target.value)} className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900" />
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => { setShowForm(false); setEditing(null); }} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold">Cancel</button>
            <button type="submit" disabled={busy} className="px-4 py-1.5 rounded-lg bg-blue-600 text-white font-semibold disabled:opacity-60">{busy ? 'Saving...' : editing ? 'Reverse & Repost' : 'Post Expense'}</button>
          </div>
        </form>
      )}

      <div className="flex flex-col sm:flex-row gap-2 mb-3 text-xs">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search expenses..." className="w-full border border-slate-300 dark:border-slate-700 rounded-lg pl-9 pr-3 py-2 bg-white dark:bg-slate-900" />
        </div>
        <select value={classFilter} onChange={(e) => setClassFilter(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-900">
          <option value="ALL">All Types</option>
          {EXPENSE_CLASSIFICATIONS.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>

      {loading ? (
        <p className="text-xs text-slate-500 dark:text-slate-400 py-3 text-center">Loading expenses...</p>
      ) : expenses.length === 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center border border-dashed border-slate-300 dark:border-slate-700 rounded-lg">No expenses recorded yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-2">Voucher / Date</th>
                <th className="py-2 pr-2">Category</th>
                <th className="py-2 pr-2">Method</th>
                <th className="py-2 pr-2 text-right">Total</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {expenses.map((ex) => (
                <tr key={ex.id} className={ex.status === 'REVERSED' ? 'opacity-60' : ''}>
                  <td className="py-2 pr-2">
                    <p className="font-mono font-semibold">{ex.voucherNumber}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">{ex.expenseDate} • {ex.status}</p>
                  </td>
                  <td className="py-2 pr-2">
                    <p className="font-medium">{ex.category}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">{ex.classification}{ex.vendorName ? ` • ${ex.vendorName}` : ''}</p>
                  </td>
                  <td className="py-2 pr-2">{ex.paymentMethod}</td>
                  <td className="py-2 pr-2 text-right font-semibold tabular-nums">{formatINR(BigInt(ex.totalPaise))}</td>
                  <td className="py-2 text-right whitespace-nowrap space-x-1">
                    {canWrite && ex.status === 'POSTED' && (
                      <>
                        <button type="button" onClick={() => openEdit(ex)} className="px-2 py-1 rounded border border-blue-200 bg-blue-50 text-blue-800 text-[11px] inline-flex items-center gap-1"><Pencil className="w-3 h-3" />Edit</button>
                        <button type="button" onClick={() => handleReverse(ex)} className="px-2 py-1 rounded border border-amber-200 bg-amber-50 text-amber-800 text-[11px] inline-flex items-center gap-1"><RotateCcw className="w-3 h-3" />Reverse</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
