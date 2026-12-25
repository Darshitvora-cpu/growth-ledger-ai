'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeftRight, Plus, RotateCcw } from 'lucide-react';
import { formatINR } from '@/lib/format';
import { hasPermission } from '@/lib/permissions';

interface PartyOption {
  id: string;
  name: string;
  partyType: string;
}

interface OpenDoc {
  id: string;
  invoiceNumber?: string;
  billNumber?: string;
  customerId?: string;
  supplierId?: string;
  openBalancePaise: string;
}

interface PaymentAllocationDto {
  id: string;
  salesInvoiceId: string | null;
  purchaseBillId: string | null;
  documentNumber: string;
  amountPaise: string;
}

interface PaymentDto {
  id: string;
  voucherNumber: string;
  paymentDate: string;
  partyName: string;
  direction: 'RECEIPT' | 'PAYMENT';
  paymentMethod: 'CASH' | 'BANK';
  referenceNo: string | null;
  amountPaise: string;
  allocatedPaise: string;
  unallocatedPaise: string;
  status: string;
  allocations?: PaymentAllocationDto[];
}

export default function PaymentsSection({
  shopId,
  role,
  onAuditRefresh,
}: {
  shopId: string;
  role: string;
  onAuditRefresh?: () => void;
}) {
  const canView = hasPermission(role, 'PARTY_LEDGER_READ');
  const canWrite = hasPermission(role, 'AI_EXPENSE_CONFIRM');

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [parties, setParties] = useState<PartyOption[]>([]);
  const [openInvoices, setOpenInvoices] = useState<OpenDoc[]>([]);
  const [openBills, setOpenBills] = useState<OpenDoc[]>([]);
  const [payments, setPayments] = useState<PaymentDto[]>([]);
  const [allocatingPayment, setAllocatingPayment] = useState<PaymentDto | null>(null);
  const [allocAmounts, setAllocAmounts] = useState<Record<string, string>>({});
  const [reversingAlloc, setReversingAlloc] = useState<{
    allocation: PaymentAllocationDto;
    voucherNumber: string;
  } | null>(null);
  const [reverseReason, setReverseReason] = useState('Allocated to wrong invoice');

  async function handleConfirmReverseAllocation() {
    if (!reversingAlloc) return;
    if (reverseReason.trim().length < 2) {
      setError('Please enter a reversal reason (at least 2 characters).');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await fetch(
        `/api/payments/allocations/${reversingAlloc.allocation.id}/reverse`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reason: reverseReason.trim() }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to reverse allocation');
        return;
      }
      setNotice(
        `Reversed allocation of ${formatINR(BigInt(reversingAlloc.allocation.amountPaise))} on ${reversingAlloc.allocation.documentNumber}.`
      );
      setReversingAlloc(null);
      await loadData();
      onAuditRefresh?.();
    } catch {
      setError('Failed to reverse allocation');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmAllocation() {
    if (!allocatingPayment) return;
    const allocations = Object.entries(allocAmounts)
      .filter(([, amt]) => Number(amt) > 0)
      .map(([docId, amt]) =>
        allocatingPayment.direction === 'RECEIPT'
          ? { salesInvoiceId: docId, amount: amt }
          : { purchaseBillId: docId, amount: amt }
      );
    if (allocations.length === 0) {
      setError('Enter an allocation amount for at least one invoice/bill.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/payments/${allocatingPayment.id}/allocate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idempotencyKey: `alloc-${allocatingPayment.id}-${Date.now()}`,
          allocations,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to allocate advance');
        return;
      }
      setNotice(`Allocated advance on ${allocatingPayment.voucherNumber}.`);
      setAllocatingPayment(null);
      setAllocAmounts({});
      await loadData();
      onAuditRefresh?.();
    } catch {
      setError('Failed to allocate advance');
    } finally {
      setBusy(false);
    }
  }
  const [summary, setSummary] = useState({
    totalReceiptsPaise: '0',
    totalPaymentsPaise: '0',
    totalUnallocatedAdvancePaise: '0',
  });

  const [showForm, setShowForm] = useState(false);
  const [fDirection, setFDirection] = useState<'RECEIPT' | 'PAYMENT'>('RECEIPT');
  const [fPartyId, setFPartyId] = useState('');
  const [fMethod, setFMethod] = useState<'CASH' | 'BANK'>('BANK');
  const [fDate, setFDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [fAmount, setFAmount] = useState('');
  const [fRef, setFRef] = useState('');
  const [fAllocDocId, setFAllocDocId] = useState('');
  const [fAllocAmount, setFAllocAmount] = useState('');

  const loadData = useCallback(async () => {
    if (!canView) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [payRes, partyRes] = await Promise.all([
        fetch('/api/payments', { cache: 'no-store' }),
        fetch('/api/parties', { cache: 'no-store' }),
      ]);
      const payData = await payRes.json();
      if (!payRes.ok) setError(payData.error || 'Could not load payments.');
      else {
        setPayments(payData.payments ?? []);
        setOpenInvoices(payData.openInvoices ?? []);
        setOpenBills(payData.openBills ?? []);
        if (payData.summary) setSummary(payData.summary);
      }
      if (partyRes.ok) {
        const pData = await partyRes.json();
        setParties(pData.parties ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [canView]);

  useEffect(() => {
    loadData();
  }, [shopId, loadData]);

  const filteredParties = parties.filter((p) =>
    fDirection === 'RECEIPT'
      ? p.partyType === 'CUSTOMER' || p.partyType === 'BOTH'
      : p.partyType === 'SUPPLIER' || p.partyType === 'BOTH'
  );

  const allocOptions =
    fDirection === 'RECEIPT'
      ? openInvoices.filter((i) => i.customerId === fPartyId)
      : openBills.filter((b) => b.supplierId === fPartyId);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const allocations =
        fAllocDocId && fAllocAmount && Number(fAllocAmount) > 0
          ? [
              fDirection === 'RECEIPT'
                ? { salesInvoiceId: fAllocDocId, amount: fAllocAmount }
                : { purchaseBillId: fAllocDocId, amount: fAllocAmount },
            ]
          : [];
      const res = await fetch('/api/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          partyId: fPartyId,
          direction: fDirection,
          paymentMethod: fMethod,
          paymentDate: fDate,
          referenceNo: fRef,
          amount: fAmount,
          idempotencyKey: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
          allocations,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not post payment.');
        return;
      }
      setShowForm(false);
      setFAmount('');
      setFAllocDocId('');
      setFAllocAmount('');
      setNotice(`Posted ${data.payment.voucherNumber} (${formatINR(BigInt(data.payment.amountPaise))}).`);
      await loadData();
      onAuditRefresh?.();
    } finally {
      setBusy(false);
    }
  }

  async function handleReverse(pay: PaymentDto) {
    const reason = window.prompt(`Reason to reverse ${pay.voucherNumber}?`);
    if (!reason || reason.trim().length < 3) return;
    setError('');
    setBusy(true);
    try {
      const res = await fetch(`/api/payments/${pay.id}/reverse`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: reason.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not reverse payment.');
        return;
      }
      setNotice(`Reversed ${pay.voucherNumber}.`);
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
          <ArrowLeftRight className="w-4 h-4 text-blue-600" />
          <h2 className="text-sm font-bold">Party Payments &amp; Settlements</h2>
        </div>
        {canWrite && (
          <button type="button" onClick={() => setShowForm((v) => !v)} className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1">
            <Plus className="w-3.5 h-3.5" />
            <span>{showForm ? 'Close' : 'Record Receipt / Payment'}</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-3 text-xs">
        <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800">
          <p className="text-[11px] text-green-700">Customer Receipts</p>
          <p className="text-base font-bold text-green-800 tabular-nums">{formatINR(BigInt(summary.totalReceiptsPaise))}</p>
        </div>
        <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800">
          <p className="text-[11px] text-amber-700">Supplier Payments</p>
          <p className="text-base font-bold text-amber-800 tabular-nums">{formatINR(BigInt(summary.totalPaymentsPaise))}</p>
        </div>
        <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Unallocated Advances</p>
          <p className="text-base font-bold tabular-nums">{formatINR(BigInt(summary.totalUnallocatedAdvancePaise))}</p>
        </div>
      </div>

      {error && <div className="mb-3 p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">{error}</div>}
      {notice && <div className="mb-3 p-2.5 rounded-lg bg-green-50 border border-green-200 text-xs text-green-800">{notice}</div>}

      {showForm && canWrite && (
        <form onSubmit={handleSave} className="mb-4 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <select value={fDirection} onChange={(e) => { setFDirection(e.target.value as 'RECEIPT' | 'PAYMENT'); setFPartyId(''); setFAllocDocId(''); }} className="border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900">
              <option value="RECEIPT">Customer Receipt (AR 1100)</option>
              <option value="PAYMENT">Supplier Payment (AP 2001)</option>
            </select>
            <select required value={fPartyId} onChange={(e) => { setFPartyId(e.target.value); setFAllocDocId(''); }} className="border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900">
              <option value="">Select {fDirection === 'RECEIPT' ? 'Customer' : 'Supplier'}...</option>
              {filteredParties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select value={fMethod} onChange={(e) => setFMethod(e.target.value as 'CASH' | 'BANK')} className="border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900">
              <option value="BANK">Bank / UPI (1010)</option>
              <option value="CASH">Cash (1001)</option>
            </select>
            <input type="text" inputMode="decimal" required placeholder="Amount ₹" value={fAmount} onChange={(e) => setFAmount(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900" />
            <input type="date" required value={fDate} onChange={(e) => setFDate(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900" />
            <input type="text" placeholder="UTR / Ref No" value={fRef} onChange={(e) => setFRef(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900" />
            <select value={fAllocDocId} onChange={(e) => setFAllocDocId(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900 sm:col-span-2">
              <option value="">Optional: Leave blank to record as advance</option>
              {allocOptions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.invoiceNumber ?? d.billNumber} — Open: {formatINR(BigInt(d.openBalancePaise))}
                </option>
              ))}
            </select>
            <input type="text" inputMode="decimal" placeholder="Allocate ₹" value={fAllocAmount} onChange={(e) => setFAllocAmount(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900" />
          </div>
          <div className="flex justify-end">
            <button type="submit" disabled={busy} className="px-4 py-1.5 rounded-lg bg-blue-600 text-white font-semibold disabled:opacity-60">{busy ? 'Posting...' : 'Post Voucher'}</button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="text-xs text-slate-500 dark:text-slate-400 py-3 text-center">Loading payments...</p>
      ) : payments.length === 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center border border-dashed border-slate-300 dark:border-slate-700 rounded-lg">No receipts or payments recorded yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-2">Voucher</th>
                <th className="py-2 pr-2">Party</th>
                <th className="py-2 pr-2 text-right">Amount</th>
                <th className="py-2 pr-2 text-right">Advance</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {payments.map((p) => (
                <tr key={p.id} className={p.status === 'REVERSED' ? 'opacity-60' : ''}>
                  <td className="py-2 pr-2">
                    <p className="font-mono font-semibold">{p.voucherNumber}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">{p.paymentDate} • {p.direction} • {p.status}</p>
                    {p.allocations && p.allocations.length > 0 && (
                      <div className="mt-1 space-y-1">
                        {p.allocations.map((a) => (
                          <div
                            key={a.id}
                            className="flex items-center gap-2 text-[11px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded px-2 py-0.5"
                          >
                            <span className="font-mono font-semibold">{a.documentNumber}</span>
                            <span className="tabular-nums text-slate-700 dark:text-slate-200">
                              {formatINR(BigInt(a.amountPaise))}
                            </span>
                            <span className="text-emerald-700 font-semibold">ALLOCATED</span>
                            {canWrite && p.status === 'POSTED' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setReversingAlloc({ allocation: a, voucherNumber: p.voucherNumber });
                                  setReverseReason('Allocated to wrong invoice');
                                }}
                                className="ml-auto text-amber-800 hover:underline font-semibold"
                              >
                                Reverse Allocation
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="py-2 pr-2">{p.partyName}</td>
                  <td className="py-2 pr-2 text-right font-semibold tabular-nums">{formatINR(BigInt(p.amountPaise))}</td>
                  <td className="py-2 pr-2 text-right tabular-nums text-slate-600 dark:text-slate-300">{formatINR(BigInt(p.unallocatedPaise))}</td>
                  <td className="py-2 text-right whitespace-nowrap space-x-1">
                    {canWrite && p.status === 'POSTED' && BigInt(p.unallocatedPaise) > 0n && (
                      <button
                        type="button"
                        onClick={() => {
                          setAllocatingPayment(p);
                          setAllocAmounts({});
                        }}
                        className="px-2 py-1 rounded border border-blue-200 bg-blue-50 text-blue-800 text-[11px] font-semibold inline-flex items-center gap-1"
                      >
                        Allocate
                      </button>
                    )}
                    {canWrite && p.status === 'POSTED' && (
                      <button type="button" onClick={() => handleReverse(p)} className="px-2 py-1 rounded border border-amber-200 bg-amber-50 text-amber-800 text-[11px] inline-flex items-center gap-1"><RotateCcw className="w-3 h-3" />Reverse</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {allocatingPayment && (
        <div className="mt-4 p-3.5 rounded-xl bg-blue-50 border border-blue-200 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-blue-900">
              Allocate Advance — {allocatingPayment.voucherNumber} ({allocatingPayment.partyName}) • Remaining:{' '}
              {formatINR(BigInt(allocatingPayment.unallocatedPaise))}
            </span>
            <button
              type="button"
              onClick={() => setAllocatingPayment(null)}
              className="text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:text-slate-100 font-semibold"
            >
              Cancel
            </button>
          </div>
          <div className="space-y-2">
            {(allocatingPayment.direction === 'RECEIPT' ? openInvoices : openBills).map((d) => (
              <div key={d.id} className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 p-2 rounded border border-blue-100">
                <div>
                  <span className="font-mono font-semibold">{d.invoiceNumber ?? d.billNumber}</span>
                  <span className="text-slate-500 dark:text-slate-400 ml-2">Open: {formatINR(BigInt(d.openBalancePaise))}</span>
                </div>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="Amount ₹"
                  value={allocAmounts[d.id] ?? ''}
                  onChange={(e) => setAllocAmounts((prev) => ({ ...prev, [d.id]: e.target.value }))}
                  className="w-28 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 text-right"
                />
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAllocatingPayment(null)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleConfirmAllocation}
              className="px-3 py-1.5 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 disabled:opacity-60"
            >
              {busy ? 'Allocating...' : 'Confirm Allocation'}
            </button>
          </div>
        </div>
      )}
      {reversingAlloc && (
        <div className="mt-4 p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2.5 text-xs">
          <p className="font-semibold text-amber-900">
            Confirm Allocation Reversal — {reversingAlloc.voucherNumber}
          </p>
          <p className="text-amber-800">
            Reverse {formatINR(BigInt(reversingAlloc.allocation.amountPaise))} allocated to{' '}
            <span className="font-mono font-semibold">{reversingAlloc.allocation.documentNumber}</span>?
            This restores the advance balance without reversing the entire payment or creating cash/bank movement.
          </p>
          <input
            type="text"
            value={reverseReason}
            onChange={(e) => setReverseReason(e.target.value)}
            placeholder="Reversal reason"
            className="w-full border border-amber-300 rounded px-2.5 py-1.5 bg-white dark:bg-slate-900"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setReversingAlloc(null)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleConfirmReverseAllocation}
              className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700 disabled:opacity-60"
            >
              {busy ? 'Reversing...' : 'Confirm Reverse Allocation'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
