'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Eye, Pencil, Plus, RotateCcw, Search, ShoppingBag, Trash2, X } from 'lucide-react';
import { formatINR, formatQty, paiseToRupeesInput } from '@/lib/format';
import { hasPermission } from '@/lib/permissions';
import BarcodeScannerModal from '@/components/BarcodeScannerModal';

interface SupplierOption {
  id: string;
  name: string;
  businessName: string | null;
  state: string | null;
}

interface ProductOption {
  id: string;
  name: string;
  sku: string;
  unit: string;
  gstRatePercent: number;
  purchasePricePaise: string | null;
}

interface PurchaseItemDto {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  unit: string;
  qtyMilli: string;
  returnedQtyMilli: string;
  unitCostExGstPaise: string;
  gstRatePercent: number;
  taxablePaise: string;
  cgstPaise: string;
  sgstPaise: string;
  igstPaise: string;
  allocatedAdditionalCostPaise: string;
  capitalizedCostPaise: string;
  landedUnitCostPaise: string;
  lineTotalPaise: string;
  batchNumber: string | null;
  expiryDate: string | null;
}

interface PurchaseReturnDto {
  id: string;
  returnNumber: string;
  returnDate: string;
  taxablePaise: string;
  totalGstPaise: string;
  itcReversedPaise: string;
  inventoryReversedPaise: string;
  grandTotalPaise: string;
  settlementMethod: string;
  reason: string;
}

interface PurchaseBillDto {
  id: string;
  billNumber: string;
  supplierInvoiceNo: string;
  billDate: string;
  supplierId: string | null;
  supplierName: string;
  supplierGstin: string | null;
  placeOfSupply: string;
  isInterState: boolean;
  taxablePaise: string;
  additionalCostPaise: string;
  cgstPaise: string;
  sgstPaise: string;
  igstPaise: string;
  totalGstPaise: string;
  itcRecoverable: boolean;
  grandTotalPaise: string;
  paymentMethod: 'CASH' | 'BANK' | 'CREDIT' | 'PARTIAL';
  cashPaidPaise: string;
  bankPaidPaise: string;
  payableDuePaise: string;
  status: string;
  journalEntryId: string | null;
  reversalReason: string | null;
  notes: string | null;
  items: PurchaseItemDto[];
  returns: PurchaseReturnDto[];
}

interface PurchaseSummaryDto {
  billCount: number;
  totalPurchasesPaise: string;
  totalItcPaise: string;
  totalPayablePaise: string;
  totalReturnsPaise: string;
}

interface DraftLine {
  productId: string;
  quantity: string;
  unitCostExGst: string;
  batchNumber: string;
  expiryDate: string;
}

interface PurchasesSectionProps {
  shopId: string;
  shopState: string;
  role: string;
  onAuditRefresh?: () => void;
}

export default function PurchasesSection({
  shopId,
  shopState,
  role,
  onAuditRefresh,
}: PurchasesSectionProps) {
  const canView = hasPermission(role, 'PRODUCT_COST_READ');
  const canManage = hasPermission(role, 'PRODUCT_MANAGE');

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');

  const [summary, setSummary] = useState<PurchaseSummaryDto>({
    billCount: 0,
    totalPurchasesPaise: '0',
    totalItcPaise: '0',
    totalPayablePaise: '0',
    totalReturnsPaise: '0',
  });
  const [bills, setBills] = useState<PurchaseBillDto[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);

  // Create / Edit form
  const [showForm, setShowForm] = useState(false);
  const [editingBill, setEditingBill] = useState<PurchaseBillDto | null>(null);
  const [fSupplierId, setFSupplierId] = useState('');
  const [fSupplierName, setFSupplierName] = useState('');
  const [fSupplierInvNo, setFSupplierInvNo] = useState('');
  const [fBillDate, setFBillDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [fPlaceOfSupply, setFPlaceOfSupply] = useState(shopState);
  const [fAdditionalCost, setFAdditionalCost] = useState('0');
  const [fPaymentMethod, setFPaymentMethod] = useState<'CASH' | 'BANK' | 'CREDIT' | 'PARTIAL'>(
    'CREDIT'
  );
  const [fCashPaid, setFCashPaid] = useState('0');
  const [fBankPaid, setFBankPaid] = useState('0');
  const [fNotes, setFNotes] = useState('');
  const [fReason, setFReason] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [fLines, setFLines] = useState<DraftLine[]>([
    { productId: '', quantity: '1', unitCostExGst: '', batchNumber: '', expiryDate: '' },
  ]);

  // Details & Return panel
  const [selectedBill, setSelectedBill] = useState<PurchaseBillDto | null>(null);
  const [returningBill, setReturningBill] = useState<PurchaseBillDto | null>(null);
  const [rSettlement, setRSettlement] = useState<'PAYABLE_ADJUSTMENT' | 'CASH' | 'BANK'>(
    'PAYABLE_ADJUSTMENT'
  );
  const [rReason, setRReason] = useState('');
  const [rDate, setRDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [rQtys, setRQtys] = useState<Record<string, string>>({});

  const loadData = useCallback(async () => {
    if (!canView) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const qs = search.trim() ? `?q=${encodeURIComponent(search.trim())}` : '';
      const [pRes, supRes, prodRes] = await Promise.all([
        fetch(`/api/purchases${qs}`, { cache: 'no-store' }),
        fetch('/api/parties?type=SUPPLIER', { cache: 'no-store' }),
        fetch('/api/products', { cache: 'no-store' }),
      ]);
      const pData = await pRes.json();
      if (!pRes.ok) {
        setError(pData.error || 'Could not load purchases.');
      } else {
        setBills(pData.bills ?? []);
        if (pData.summary) setSummary(pData.summary);
      }
      if (supRes.ok) {
        const supData = await supRes.json();
        setSuppliers(supData.parties ?? []);
      }
      if (prodRes.ok) {
        const prodData = await prodRes.json();
        setProducts(prodData.products ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [canView, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadData();
    }, 150);
    return () => clearTimeout(timer);
  }, [shopId, loadData]);

  function openNewBill() {
    setError('');
    setNotice('');
    setEditingBill(null);
    setReturningBill(null);
    setFSupplierId('');
    setFSupplierName('');
    setFSupplierInvNo('');
    setFBillDate(new Date().toISOString().slice(0, 10));
    setFPlaceOfSupply(shopState);
    setFAdditionalCost('0');
    setFPaymentMethod('CREDIT');
    setFCashPaid('0');
    setFBankPaid('0');
    setFNotes('');
    setFReason('');
    setFLines([
      {
        productId: products[0]?.id ?? '',
        quantity: '1',
        unitCostExGst:
          products[0]?.purchasePricePaise !== null && products[0]?.purchasePricePaise
            ? paiseToRupeesInput(products[0].purchasePricePaise)
            : '',
        batchNumber: '',
        expiryDate: '',
      },
    ]);
    setShowForm(true);
  }

  function openEditBill(bill: PurchaseBillDto) {
    setError('');
    setNotice('');
    setReturningBill(null);
    setEditingBill(bill);
    setFSupplierId(bill.supplierId ?? '');
    setFSupplierName(bill.supplierName);
    setFSupplierInvNo(bill.supplierInvoiceNo);
    setFBillDate(bill.billDate);
    setFPlaceOfSupply(bill.placeOfSupply);
    setFAdditionalCost(paiseToRupeesInput(bill.additionalCostPaise));
    setFPaymentMethod(bill.paymentMethod);
    setFCashPaid(paiseToRupeesInput(bill.cashPaidPaise));
    setFBankPaid(paiseToRupeesInput(bill.bankPaidPaise));
    setFNotes(bill.notes ?? '');
    setFReason('Corrected purchase bill');
    setFLines(
      bill.items.map((it) => ({
        productId: it.productId,
        quantity: formatQty(BigInt(it.qtyMilli)),
        unitCostExGst: paiseToRupeesInput(it.unitCostExGstPaise),
        batchNumber: it.batchNumber ?? '',
        expiryDate: it.expiryDate ?? '',
      }))
    );
    setShowForm(true);
  }

  function openReturnPanel(bill: PurchaseBillDto) {
    setError('');
    setNotice('');
    setShowForm(false);
    setEditingBill(null);
    setReturningBill(bill);
    setRSettlement(bill.supplierId ? 'PAYABLE_ADJUSTMENT' : 'CASH');
    setRReason('');
    setRDate(new Date().toISOString().slice(0, 10));
    const defaults: Record<string, string> = {};
    for (const it of bill.items) {
      defaults[it.id] = '';
    }
    setRQtys(defaults);
  }

  function updateLine(idx: number, patch: Partial<DraftLine>) {
    setFLines((prev) =>
      prev.map((line, i) => {
        if (i !== idx) return line;
        const next = { ...line, ...patch };
        if (patch.productId && !patch.unitCostExGst) {
          const prod = products.find((p) => p.id === patch.productId);
          if (prod?.purchasePricePaise) {
            next.unitCostExGst = paiseToRupeesInput(prod.purchasePricePaise);
          }
        }
        return next;
      })
    );
  }

  async function handleSaveBill(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const payload = {
        supplierId: fSupplierId || null,
        supplierName: fSupplierName,
        supplierInvoiceNo: fSupplierInvNo,
        billDate: fBillDate,
        placeOfSupply: fPlaceOfSupply,
        additionalCost: fAdditionalCost || '0',
        paymentMethod: fPaymentMethod,
        cashPaid: fCashPaid || '0',
        bankPaid: fBankPaid || '0',
        notes: fNotes,
        ...(editingBill
          ? { reason: fReason || 'Purchase bill updated' }
          : { idempotencyKey: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}` }),
        items: fLines.filter((l) => l.productId),
      };

      const url = editingBill ? `/api/purchases/${editingBill.id}` : '/api/purchases';
      const method = editingBill ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not save purchase bill.');
        return;
      }

      setShowForm(false);
      setEditingBill(null);
      setNotice(
        editingBill
          ? `Replaced bill with ${data.bill.billNumber} (original preserved as REVERSED).`
          : `Posted purchase bill ${data.bill.billNumber} (${formatINR(BigInt(data.bill.grandTotalPaise))}).`
      );
      setSelectedBill(data.bill);
      await loadData();
      onAuditRefresh?.();
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitReturn(e: React.FormEvent) {
    e.preventDefault();
    if (!returningBill) return;
    setError('');
    setNotice('');
    const items = Object.entries(rQtys)
      .filter(([, q]) => q.trim() !== '' && Number(q) > 0)
      .map(([purchaseBillItemId, quantity]) => ({ purchaseBillItemId, quantity: quantity.trim() }));

    if (items.length === 0) {
      setError('Enter a return quantity for at least one line item.');
      return;
    }

    setBusy(true);
    try {
      const res = await fetch(`/api/purchases/${returningBill.id}/return`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          returnDate: rDate,
          settlementMethod: rSettlement,
          reason: rReason,
          idempotencyKey: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
          items,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not post purchase return.');
        return;
      }

      setNotice(
        `Posted purchase return ${data.purchaseReturn.returnNumber} (${formatINR(BigInt(data.purchaseReturn.grandTotalPaise))}).`
      );
      setReturningBill(null);
      setSelectedBill(null);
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
          <ShoppingBag className="w-4 h-4 text-blue-600" />
          <h2 className="text-sm font-bold">Purchases &amp; Purchase Returns</h2>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={openNewBill}
            className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1 hover:bg-blue-700"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Record Purchase</span>
          </button>
        )}
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3 text-xs">
        <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800">
          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Posted Bills</p>
          <p className="text-base font-bold tabular-nums">{summary.billCount}</p>
        </div>
        <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800">
          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Total Purchases</p>
          <p className="text-base font-bold tabular-nums">
            {formatINR(BigInt(summary.totalPurchasesPaise))}
          </p>
        </div>
        <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800">
          <p className="text-[11px] text-green-700 font-medium">Net Input GST (1300)</p>
          <p className="text-base font-bold text-green-800 tabular-nums">
            {formatINR(BigInt(summary.totalItcPaise))}
          </p>
        </div>
        <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800">
          <p className="text-[11px] text-amber-700 font-medium">Purchase Returns</p>
          <p className="text-base font-bold text-amber-800 tabular-nums">
            {formatINR(BigInt(summary.totalReturnsPaise))}
          </p>
        </div>
      </div>

      {error && (
        <div className="mb-3 p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="mb-3 p-2.5 rounded-lg bg-green-50 border border-green-200 text-xs text-green-800">
          {notice}
        </div>
      )}

      {/* Create / Edit Purchase Form */}
      {showForm && canManage && (
        <form
          onSubmit={handleSaveBill}
          className="mb-4 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 space-y-3 text-xs"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-slate-800">
              {editingBill
                ? `Replace Purchase Bill: ${editingBill.billNumber} (Reversal + Repost)`
                : 'New Purchase Bill'}
            </h3>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingBill(null);
              }}
              className="text-slate-500 dark:text-slate-400 hover:text-slate-800"
            >
              Close
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-200">Supplier</span>
              <select
                value={fSupplierId}
                onChange={(e) => {
                  const id = e.target.value;
                  setFSupplierId(id);
                  const sup = suppliers.find((s) => s.id === id);
                  if (sup) {
                    setFSupplierName(sup.name);
                    if (sup.state) setFPlaceOfSupply(sup.state);
                  }
                }}
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900"
              >
                <option value="">— Cash / General Supplier —</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.businessName ? ` (${s.businessName})` : ''}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-200">Supplier Invoice No *</span>
              <input
                type="text"
                required
                value={fSupplierInvNo}
                onChange={(e) => setFSupplierInvNo(e.target.value)}
                placeholder="e.g. SUP-INV-101"
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900"
              />
            </label>

            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-200">Bill Date *</span>
              <input
                type="date"
                required
                value={fBillDate}
                onChange={(e) => setFBillDate(e.target.value)}
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900"
              />
            </label>

            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-200">Place of Supply (State)</span>
              <input
                type="text"
                value={fPlaceOfSupply}
                onChange={(e) => setFPlaceOfSupply(e.target.value)}
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900"
              />
            </label>

            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-200">Freight / Additional Cost (₹)</span>
              <input
                type="text"
                inputMode="decimal"
                value={fAdditionalCost}
                onChange={(e) => setFAdditionalCost(e.target.value)}
                placeholder="0.00"
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900"
              />
            </label>

            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-200">Payment Method</span>
              <select
                value={fPaymentMethod}
                onChange={(e) =>
                  setFPaymentMethod(e.target.value as 'CASH' | 'BANK' | 'CREDIT' | 'PARTIAL')
                }
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900"
              >
                <option value="CREDIT">Credit (Supplier Payable 2001)</option>
                <option value="CASH">Paid in Cash (1001)</option>
                <option value="BANK">Paid by Bank / UPI (1010)</option>
                <option value="PARTIAL">Partial Payment</option>
              </select>
            </label>

            {fPaymentMethod === 'PARTIAL' && (
              <>
                <label className="block">
                  <span className="font-medium text-slate-700 dark:text-slate-200">Cash Paid (₹)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={fCashPaid}
                    onChange={(e) => setFCashPaid(e.target.value)}
                    className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900"
                  />
                </label>
                <label className="block">
                  <span className="font-medium text-slate-700 dark:text-slate-200">Bank Paid (₹)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={fBankPaid}
                    onChange={(e) => setFBankPaid(e.target.value)}
                    className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900"
                  />
                </label>
              </>
            )}

            <label className="block sm:col-span-2">
              <span className="font-medium text-slate-700 dark:text-slate-200">Notes</span>
              <input
                type="text"
                value={fNotes}
                onChange={(e) => setFNotes(e.target.value)}
                placeholder="Optional bill notes"
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900"
              />
            </label>

            {editingBill && (
              <label className="block">
                <span className="font-medium text-slate-700 dark:text-slate-200">Reason for Replacement *</span>
                <input
                  type="text"
                  required
                  value={fReason}
                  onChange={(e) => setFReason(e.target.value)}
                  className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900"
                />
              </label>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-700 dark:text-slate-200">Line Items (Ex-GST Unit Cost)</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="px-2.5 py-1 rounded border border-blue-200 bg-blue-50 text-blue-800 font-semibold"
                >
                  Scan Barcode
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setFLines((prev) => [
                      ...prev,
                      { productId: '', quantity: '1', unitCostExGst: '', batchNumber: '', expiryDate: '' },
                    ])
                  }
                  className="text-blue-600 font-semibold hover:underline"
              >
                + Add Line
              </button>
              </div>
            </div>
            {fLines.map((line, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                <select
                  required
                  value={line.productId}
                  onChange={(e) => updateLine(idx, { productId: e.target.value })}
                  className="sm:col-span-4 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900"
                >
                  <option value="">Select Product...</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.gstRatePercent}% GST)
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  placeholder="Qty"
                  value={line.quantity}
                  onChange={(e) => updateLine(idx, { quantity: e.target.value })}
                  className="sm:col-span-2 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900"
                />
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  placeholder="Cost ex-GST ₹"
                  value={line.unitCostExGst}
                  onChange={(e) => updateLine(idx, { unitCostExGst: e.target.value })}
                  className="sm:col-span-2 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900"
                />
                <input
                  type="text"
                  placeholder="Batch"
                  value={line.batchNumber}
                  onChange={(e) => updateLine(idx, { batchNumber: e.target.value })}
                  className="sm:col-span-2 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900"
                />
                <input
                  type="date"
                  value={line.expiryDate}
                  onChange={(e) => updateLine(idx, { expiryDate: e.target.value })}
                  className="sm:col-span-1 border border-slate-300 dark:border-slate-700 rounded-lg px-1.5 py-2 bg-white dark:bg-slate-900"
                />
                <button
                  type="button"
                  disabled={fLines.length <= 1}
                  onClick={() => setFLines((prev) => prev.filter((_, i) => i !== idx))}
                  className="sm:col-span-1 p-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 disabled:opacity-40 inline-flex justify-center"
                  title="Remove line"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingBill(null);
              }}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 disabled:opacity-60"
            >
              {busy ? 'Posting...' : editingBill ? 'Reverse & Repost Bill' : 'Post Purchase Bill'}
            </button>
          </div>
        </form>
      )}

      {/* Purchase Return Form */}
      {returningBill && canManage && (
        <form
          onSubmit={handleSubmitReturn}
          className="mb-4 p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-3 text-xs"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-amber-900">
              Purchase Return against {returningBill.billNumber} ({returningBill.supplierName})
            </h3>
            <button
              type="button"
              onClick={() => setReturningBill(null)}
              className="text-amber-800 hover:underline"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label className="block">
              <span className="font-medium">Return Date</span>
              <input
                type="date"
                required
                value={rDate}
                onChange={(e) => setRDate(e.target.value)}
                className="mt-1 w-full border border-amber-300 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900"
              />
            </label>
            <label className="block">
              <span className="font-medium">Settlement</span>
              <select
                value={rSettlement}
                onChange={(e) =>
                  setRSettlement(e.target.value as 'PAYABLE_ADJUSTMENT' | 'CASH' | 'BANK')
                }
                className="mt-1 w-full border border-amber-300 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900"
              >
                {returningBill.supplierId && (
                  <option value="PAYABLE_ADJUSTMENT">Reduce Supplier Payable (2001)</option>
                )}
                <option value="CASH">Cash Refund (1001)</option>
                <option value="BANK">Bank Refund (1010)</option>
              </select>
            </label>
            <label className="block">
              <span className="font-medium">Reason *</span>
              <input
                type="text"
                required
                minLength={3}
                value={rReason}
                onChange={(e) => setRReason(e.target.value)}
                placeholder="e.g. Damaged packaging"
                className="mt-1 w-full border border-amber-300 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900"
              />
            </label>
          </div>

          <div className="space-y-1.5">
            {returningBill.items.map((it) => {
              const rem = BigInt(it.qtyMilli) - BigInt(it.returnedQtyMilli);
              return (
                <div
                  key={it.id}
                  className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 p-2 rounded border border-amber-200"
                >
                  <div>
                    <span className="font-semibold">{it.productName}</span>
                    <span className="text-slate-500 dark:text-slate-400">
                      {' '}
                      • Returnable: {formatQty(rem, it.unit)} @ {formatINR(BigInt(it.unitCostExGstPaise))}
                    </span>
                  </div>
                  <input
                    type="text"
                    inputMode="decimal"
                    disabled={rem <= 0n}
                    placeholder="Return qty"
                    value={rQtys[it.id] ?? ''}
                    onChange={(e) => setRQtys((prev) => ({ ...prev, [it.id]: e.target.value }))}
                    className="w-28 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 bg-white dark:bg-slate-900 disabled:bg-slate-100"
                  />
                </div>
              );
            })}
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700 disabled:opacity-60"
            >
              {busy ? 'Posting Return...' : 'Confirm & Post Return'}
            </button>
          </div>
        </form>
      )}

      {/* Search */}
      <div className="relative mb-3">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by bill number, supplier invoice, or supplier name..."
          className="w-full border border-slate-300 dark:border-slate-700 rounded-lg pl-9 pr-3 py-2 text-xs bg-white dark:bg-slate-900"
        />
      </div>

      {/* Selected Bill Detail Panel */}
      {selectedBill && (
        <div className="mb-4 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-blue-200 text-xs space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-slate-900 dark:text-slate-100">
                {selectedBill.billNumber} • {selectedBill.supplierName} (Inv: {selectedBill.supplierInvoiceNo})
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                {selectedBill.billDate} • {selectedBill.isInterState ? 'Inter-State (IGST)' : 'Intra-State (CGST/SGST)'} •{' '}
                {selectedBill.itcRecoverable ? 'ITC Recoverable (1300)' : 'GST Capitalized to Inventory'} • Status: {selectedBill.status}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedBill(null)}
              className="p-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              title="Close details"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left border-collapse text-[11px]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-1.5 px-2">Item</th>
                  <th className="py-1.5 px-2 text-right">Qty / Ret</th>
                  <th className="py-1.5 px-2 text-right">Ex-GST</th>
                  <th className="py-1.5 px-2 text-right">Add. Cost</th>
                  <th className="py-1.5 px-2 text-right">Landed/Unit</th>
                  <th className="py-1.5 px-2 text-right">GST</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {selectedBill.items.map((it) => (
                  <tr key={it.id}>
                    <td className="py-1.5 px-2 font-medium">{it.productName}</td>
                    <td className="py-1.5 px-2 text-right tabular-nums">
                      {formatQty(BigInt(it.qtyMilli), it.unit)} / {formatQty(BigInt(it.returnedQtyMilli))}
                    </td>
                    <td className="py-1.5 px-2 text-right tabular-nums">
                      {formatINR(BigInt(it.unitCostExGstPaise))}
                    </td>
                    <td className="py-1.5 px-2 text-right tabular-nums">
                      {formatINR(BigInt(it.allocatedAdditionalCostPaise))}
                    </td>
                    <td className="py-1.5 px-2 text-right tabular-nums font-semibold">
                      {formatINR(BigInt(it.landedUnitCostPaise))}
                    </td>
                    <td className="py-1.5 px-2 text-right tabular-nums">
                      {formatINR(BigInt(it.cgstPaise) + BigInt(it.sgstPaise) + BigInt(it.igstPaise))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {selectedBill.returns.length > 0 && (
            <div className="pt-1">
              <p className="font-semibold text-amber-800 mb-1">Returns ({selectedBill.returns.length}):</p>
              {selectedBill.returns.map((r) => (
                <p key={r.id} className="text-[11px] text-slate-700 dark:text-slate-200">
                  {r.returnNumber} ({r.returnDate}) — {formatINR(BigInt(r.grandTotalPaise))} via {r.settlementMethod} • {r.reason}
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      {/* History Table */}
      {loading ? (
        <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">Loading purchase bills...</p>
      ) : bills.length === 0 ? (
        <div className="p-6 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-500 dark:text-slate-400">
          No purchase bills recorded yet. Click &quot;Record Purchase&quot; to create inventory lots and input GST entries.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-3 font-semibold">Bill / Supplier Inv</th>
                <th className="py-2 pr-3 font-semibold">Supplier</th>
                <th className="py-2 pr-3 font-semibold">Status</th>
                <th className="py-2 pr-3 font-semibold text-right">Total</th>
                <th className="py-2 pr-3 font-semibold text-right">Payable Due</th>
                <th className="py-2 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {bills.map((b) => (
                <tr key={b.id} className={b.status === 'REVERSED' ? 'opacity-60' : 'hover:bg-slate-50 dark:bg-slate-800'}>
                  <td className="py-2.5 pr-3">
                    <p className="font-mono font-semibold text-slate-900 dark:text-slate-100">{b.billNumber}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {b.supplierInvoiceNo} • {b.billDate}
                    </p>
                  </td>
                  <td className="py-2.5 pr-3">{b.supplierName}</td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                        b.status === 'POSTED'
                          ? 'bg-green-100 text-green-800'
                          : 'bg-slate-200 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {b.status}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">
                    {formatINR(BigInt(b.grandTotalPaise))}
                  </td>
                  <td className="py-2.5 pr-3 text-right tabular-nums text-amber-800">
                    {formatINR(BigInt(b.payableDuePaise))}
                  </td>
                  <td className="py-2.5 text-right whitespace-nowrap space-x-1">
                    <button
                      type="button"
                      onClick={() => setSelectedBill(b)}
                      className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <Eye className="w-3 h-3" />
                      Details
                    </button>
                    {canManage && b.status === 'POSTED' && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditBill(b)}
                          className="px-2 py-1 rounded border border-blue-200 bg-blue-50 text-blue-800 text-[11px] font-semibold inline-flex items-center gap-1"
                        >
                          <Pencil className="w-3 h-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => openReturnPanel(b)}
                          className="px-2 py-1 rounded border border-amber-200 bg-amber-50 text-amber-800 text-[11px] font-semibold inline-flex items-center gap-1"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Return
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <BarcodeScannerModal
        open={scannerOpen}
        title="Scan Barcode for Purchase"
        onClose={() => setScannerOpen(false)}
        onDetected={(code) => {
          void fetch(`/api/products/barcode/${encodeURIComponent(code)}`)
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => {
              if (d?.product) {
                setFLines((prev) => {
                  const idx = prev.findIndex((l) => l.productId === d.product.id);
                  if (idx >= 0) {
                    const copy = [...prev];
                    copy[idx] = {
                      ...copy[idx],
                      quantity: String(Number(copy[idx].quantity || '0') + 1),
                    };
                    return copy;
                  }
                  const emptyIdx = prev.findIndex((l) => !l.productId);
                  const newLine = {
                    productId: d.product.id,
                    quantity: '1',
                    unitCostExGst: paiseToRupeesInput(BigInt(d.product.purchasePricePaise)),
                    batchNumber: '',
                    expiryDate: '',
                  };
                  if (emptyIdx >= 0) {
                    const copy = [...prev];
                    copy[emptyIdx] = newLine;
                    return copy;
                  }
                  return [...prev, newLine];
                });
              } else {
                setError(`No product found for barcode ${code}`);
              }
            });
        }}
      />
    </section>
  );
}
