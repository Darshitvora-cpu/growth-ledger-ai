'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import { formatINR } from '@/lib/format';
import { hasPermission } from '@/lib/permissions';

interface ReportPayload {
  range: { period: string; label: string; from: string; to: string };
  profitAndLoss: {
    netSalesPaise: string;
    cogsPaise: string;
    grossProfitPaise: string;
    operatingExpensesPaise: string;
    inventoryAdjustmentPaise: string;
    financeCostPaise: string;
    netProfitPaise: string;
  };
  purchaseSummary: { netPurchasesPaise: string; billCount: number };
  expenseBreakdown: Array<{ category: string; classification: string; amountPaise: string }>;
  balances: {
    cashBalancePaise: string;
    bankBalancePaise: string;
    customerReceivablesSubledgerPaise: string;
    supplierPayablesSubledgerPaise: string;
  };
  gstSummary: {
    periodOutputGstPaise: string;
    periodInputGstPaise: string;
    cumulativeNetGstPayablePaise: string;
  };
  inventoryValuation: {
    costingMethod: string;
    glValuePaise: string;
    subledgerValuePaise: string;
    isReconciled: boolean;
  };
  trialBalance: { isBalanced: boolean; totalDebitPaise: string; totalCreditPaise: string };
}

export default function ReportsSection({ shopId, role }: { shopId: string; role: string }) {
  const canView = hasPermission(role, 'REPORTS_PROFIT_READ');
  const todayStr = new Date().toISOString().slice(0, 10);
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly' | 'custom'>('monthly');
  const [fromDate, setFromDate] = useState(todayStr);
  const [toDate, setToDate] = useState(todayStr);
  const [appliedRange, setAppliedRange] = useState<{ from: string; to: string }>({
    from: todayStr,
    to: todayStr,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [report, setReport] = useState<ReportPayload | null>(null);

  const loadReport = useCallback(async () => {
    if (!canView) {
      setLoading(false);
      return;
    }
    if (period === 'custom') {
      if (!appliedRange.from || !appliedRange.to) {
        setError('Please select both From Date and To Date.');
        setLoading(false);
        return;
      }
      if (appliedRange.from > appliedRange.to) {
        setError('From Date cannot be after To Date.');
        setLoading(false);
        return;
      }
    }
    setLoading(true);
    setError('');
    try {
      const qs =
        period === 'custom'
          ? `period=custom&from=${encodeURIComponent(appliedRange.from)}&to=${encodeURIComponent(appliedRange.to)}`
          : `period=${period}`;
      const res = await fetch(`/api/reports?${qs}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) setError(data.error || 'Could not load report.');
      else setReport(data);
    } finally {
      setLoading(false);
    }
  }, [canView, period, appliedRange]);

  useEffect(() => {
    loadReport();
  }, [shopId, loadReport]);

  if (!canView) return null;

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-blue-600" />
          <h2 className="text-sm font-bold">Financial Reports &amp; Profit / Loss</h2>
        </div>
        <div className="flex flex-wrap gap-1 text-[11px] font-semibold">
          {(['daily', 'weekly', 'monthly', 'quarterly', 'yearly', 'custom'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={`px-2.5 py-1 rounded border capitalize ${
                period === p ? 'bg-blue-600 text-white border-blue-600' : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      {period === 'custom' && (
        <div className="flex flex-wrap items-end gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 text-xs">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">From Date</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">To Date</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5"
            />
          </label>
          <button
            type="button"
            onClick={() => {
              if (!fromDate || !toDate) {
                setError('Please select both From Date and To Date.');
                return;
              }
              if (fromDate > toDate) {
                setError('From Date cannot be after To Date.');
                return;
              }
              setError('');
              setAppliedRange({ from: fromDate, to: toDate });
            }}
            className="px-3 py-1.5 rounded bg-blue-600 text-white font-semibold hover:bg-blue-700"
          >
            Apply
          </button>
        </div>
      )}

      {error && <div className="p-2.5 rounded-lg bg-red-50 text-red-700 text-xs">{error}</div>}
      {loading || !report ? (
        <p className="text-xs text-slate-500 dark:text-slate-400 py-3 text-center">Loading financial statements...</p>
      ) : (
        <div className="space-y-3 text-xs">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Period: <strong>{report.range.label}</strong> ({report.range.from} to {report.range.to}) • Trial Balance:{' '}
            <strong className={report.trialBalance.isBalanced ? 'text-green-700' : 'text-red-700'}>
              {report.trialBalance.isBalanced ? 'Balanced' : 'Unbalanced'}
            </strong>{' '}
            • Inventory GL vs Stock:{' '}
            <strong className={report.inventoryValuation.isReconciled ? 'text-green-700' : 'text-red-700'}>
              {report.inventoryValuation.isReconciled ? 'Reconciled' : 'Mismatch'}
            </strong>
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Net Sales (Ex-GST)</p>
              <p className="font-bold tabular-nums">{formatINR(BigInt(report.profitAndLoss.netSalesPaise))}</p>
            </div>
            <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Gross Profit</p>
              <p className="font-bold tabular-nums">{formatINR(BigInt(report.profitAndLoss.grossProfitPaise))}</p>
            </div>
            <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Net Profit</p>
              <p className="font-bold text-green-800 tabular-nums">{formatINR(BigInt(report.profitAndLoss.netProfitPaise))}</p>
            </div>
            <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Net Purchases</p>
              <p className="font-bold tabular-nums">{formatINR(BigInt(report.purchaseSummary.netPurchasesPaise))}</p>
            </div>
            <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Cash (1001) / Bank (1010)</p>
              <p className="font-bold tabular-nums">
                {formatINR(BigInt(report.balances.cashBalancePaise))} / {formatINR(BigInt(report.balances.bankBalancePaise))}
              </p>
            </div>
            <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Receivables / Payables</p>
              <p className="font-bold tabular-nums">
                {formatINR(BigInt(report.balances.customerReceivablesSubledgerPaise))} / {formatINR(BigInt(report.balances.supplierPayablesSubledgerPaise))}
              </p>
            </div>
            <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Net GST Payable</p>
              <p className="font-bold text-amber-800 tabular-nums">{formatINR(BigInt(report.gstSummary.cumulativeNetGstPayablePaise))}</p>
            </div>
            <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Inventory ({report.inventoryValuation.costingMethod})</p>
              <p className="font-bold tabular-nums">{formatINR(BigInt(report.inventoryValuation.glValuePaise))}</p>
            </div>
          </div>

          {/* Balance Sheet Summary */}
          {(() => {
            const cash = BigInt(report.balances.cashBalancePaise);
            const bank = BigInt(report.balances.bankBalancePaise);
            const ar = BigInt(report.balances.customerReceivablesSubledgerPaise);
            const inv = BigInt(report.inventoryValuation.glValuePaise);
            const totalAssets = cash + bank + ar + inv;
            const ap = BigInt(report.balances.supplierPayablesSubledgerPaise);
            const gstPay = BigInt(report.gstSummary.cumulativeNetGstPayablePaise);
            const totalLiabilities = ap + (gstPay > 0n ? gstPay : 0n);
            const netEquity = totalAssets - totalLiabilities;
            return (
              <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold">Balance Sheet Snapshot</h3>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">Assets = Liabilities + Equity</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                  <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                    <p className="text-slate-500 dark:text-slate-400">Total Assets (Cash+Bank+AR+Inv)</p>
                    <p className="font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{formatINR(totalAssets)}</p>
                  </div>
                  <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                    <p className="text-slate-500 dark:text-slate-400">Total Liabilities (AP+GST)</p>
                    <p className="font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400">{formatINR(totalLiabilities)}</p>
                  </div>
                  <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                    <p className="text-slate-500 dark:text-slate-400">Net Equity / Capital</p>
                    <p className="font-bold font-mono tabular-nums text-blue-700 dark:text-blue-400">{formatINR(netEquity)}</p>
                  </div>
                </div>
              </div>
            );
          })()}

          {report.expenseBreakdown.length > 0 && (
            <div className="overflow-x-auto rounded border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-1.5 px-2">Category</th>
                    <th className="py-1.5 px-2">Classification</th>
                    <th className="py-1.5 px-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {report.expenseBreakdown.map((eb) => (
                    <tr key={`${eb.classification}-${eb.category}`}>
                      <td className="py-1.5 px-2 font-medium">{eb.category}</td>
                      <td className="py-1.5 px-2 text-slate-500 dark:text-slate-400">{eb.classification}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums font-semibold">{formatINR(BigInt(eb.amountPaise))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
