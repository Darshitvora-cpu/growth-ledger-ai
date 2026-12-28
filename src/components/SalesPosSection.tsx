'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Barcode,
  Eye,
  MessageCircle,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { formatINR, formatQty, paiseToRupeesInput } from '@/lib/format';
import { hasPermission } from '@/lib/permissions';
import BarcodeScannerModal from '@/components/BarcodeScannerModal';

interface CustomerOption {
  id: string;
  name: string;
  businessName: string | null;
  mobile: string | null;
  state: string | null;
}

interface ProductOption {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  unit: string;
  gstRatePercent: number;
  taxInclusive: boolean;
  sellingPricePaise: string;
  currentStockMilli: string;
}

interface SaleItemDto {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  unit: string;
  qtyMilli: string;
  returnedQtyMilli: string;
  unitPricePaise: string;
  discountPaise: string;
  gstRatePercent: number;
  taxablePaise: string;
  cgstPaise: string;
  sgstPaise: string;
  igstPaise: string;
  lineTotalPaise: string;
  cogsPaise: string | null;
}

interface SalesReturnDto {
  id: string;
  returnNumber: string;
  returnDate: string;
  taxablePaise: string;
  totalGstPaise: string;
  grandTotalPaise: string;
  cogsRestoredPaise: string | null;
  settlementMethod: string;
  reason: string;
}

interface SalesInvoiceDto {
  id: string;
  invoiceNumber: string;
  invoiceDate: string;
  customerId: string | null;
  customerName: string;
  customerMobile: string | null;
  placeOfSupply: string;
  isInterState: boolean;
  isTaxInclusive: boolean;
  gstEnabled: boolean;
  discountPaise: string;
  taxablePaise: string;
  cgstPaise: string;
  sgstPaise: string;
  igstPaise: string;
  totalGstPaise: string;
  grandTotalPaise: string;
  cogsPaise: string | null;
  grossProfitPaise: string | null;
  paymentMethod: string;
  cashPaidPaise: string;
  bankPaidPaise: string;
  creditDuePaise: string;
  status: string;
  notes: string | null;
  items: SaleItemDto[];
  returns: SalesReturnDto[];
}

interface DailySummaryDto {
  date: string;
  billCount: number;
  taxablePaise: string;
  gstPaise: string;
  grandTotalPaise: string;
  cashPaise: string;
  bankPaise: string;
  creditPaise: string;
  grossProfitPaise: string | null;
}

interface SalesSummaryDto {
  invoiceCount: number;
  netSalesExGstPaise: string;
  netOutputGstPaise: string;
  grossBillingPaise: string;
  totalReturnsPaise: string;
  cogsPaise: string | null;
  grossProfitPaise: string | null;
}

interface CartLine {
  productId: string;
  quantity: string;
  unitPrice: string;
  discountAmount: string;
}

interface SalesPosSectionProps {
  shopId: string;
  shopState: string;
  role: string;
  onAuditRefresh?: () => void;
}

export default function SalesPosSection({
  shopId,
  shopState,
  role,
  onAuditRefresh,
}: SalesPosSectionProps) {
  const canBill = hasPermission(role, 'AI_SALE_CONFIRM');
  const canProfit = hasPermission(role, 'REPORTS_PROFIT_READ');
  const canView = canBill || canProfit;

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [waLoading, setWaLoading] = useState(false);
  const [waPreview, setWaPreview] = useState<{
    messageText: string;
    recipientName: string;
    url: string;
    recipientPhone: string | null;
    missingPhone: boolean;
  } | null>(null);

  async function openWhatsAppPreview(invoiceId: string) {
    setWaLoading(true);
    setError('');
    try {
      const res = await fetch('/api/whatsapp/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'INVOICE', invoiceId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to build WhatsApp preview');
        return;
      }
      setWaPreview(data);
    } catch {
      setError('Failed to build WhatsApp preview');
    } finally {
      setWaLoading(false);
    }
  }

  const [summary, setSummary] = useState<SalesSummaryDto>({
    invoiceCount: 0,
    netSalesExGstPaise: '0',
    netOutputGstPaise: '0',
    grossBillingPaise: '0',
    totalReturnsPaise: '0',
    cogsPaise: null,
    grossProfitPaise: null,
  });
  const [dailySummary, setDailySummary] = useState<DailySummaryDto[]>([]);
  const [invoices, setInvoices] = useState<SalesInvoiceDto[]>([]);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);

  // POS Form
  const [showPos, setShowPos] = useState(false);
  const [barcodeInput, setBarcodeInput] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [fCustomerId, setFCustomerId] = useState('');
  const [saleMode, setSaleMode] = useState<'RETAIL' | 'WHOLESALE'>('RETAIL');
  const [fCustomerName, setFCustomerName] = useState('');
  const [fCustomerMobile, setFCustomerMobile] = useState('');
  const [fPlaceOfSupply, setFPlaceOfSupply] = useState(shopState);
  const [fInvoiceDate, setFInvoiceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [fTaxInclusive, setFTaxInclusive] = useState(true);
  const [fPaymentMethod, setFPaymentMethod] = useState<
    'CASH' | 'UPI' | 'CARD' | 'CREDIT' | 'SPLIT' | 'PARTIAL'
  >('CASH');
  const [fCashPaid, setFCashPaid] = useState('0');
  const [fBankPaid, setFBankPaid] = useState('0');
  const [fNotes, setFNotes] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);

  // Details & Return panel
  const [selectedInvoice, setSelectedInvoice] = useState<SalesInvoiceDto | null>(null);
  const [returningInvoice, setReturningInvoice] = useState<SalesInvoiceDto | null>(null);
  const [rSettlement, setRSettlement] = useState<'CASH' | 'BANK' | 'CREDIT_ADJUSTMENT'>('CASH');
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
      const params = new URLSearchParams();
      if (search.trim()) params.set('q', search.trim());
      if (dateFilter) params.set('date', dateFilter);

      const [sRes, cRes, pRes] = await Promise.all([
        fetch(`/api/sales?${params.toString()}`, { cache: 'no-store' }),
        fetch('/api/parties?type=CUSTOMER', { cache: 'no-store' }),
        fetch('/api/products', { cache: 'no-store' }),
      ]);
      const sData = await sRes.json();
      if (!sRes.ok) {
        setError(sData.error || 'Could not load sales.');
      } else {
        setInvoices(sData.invoices ?? []);
        setDailySummary(sData.dailySummary ?? []);
        if (sData.summary) setSummary(sData.summary);
      }
      if (cRes.ok) {
        const cData = await cRes.json();
        setCustomers(cData.parties ?? []);
      }
      if (pRes.ok) {
        const pData = await pRes.json();
        setProducts(pData.products ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [canView, search, dateFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadData();
    }, 150);
    return () => clearTimeout(timer);
  }, [shopId, loadData]);

  function openNewPos() {
    setError('');
    setNotice('');
    setReturningInvoice(null);
    setFCustomerId('');
    setFCustomerName('');
    setFCustomerMobile('');
    setFPlaceOfSupply(shopState);
    setFInvoiceDate(new Date().toISOString().slice(0, 10));
    setFTaxInclusive(true);
    setFPaymentMethod('CASH');
    setFCashPaid('0');
    setFBankPaid('0');
    setFNotes('');
    setBarcodeInput('');
    setCart(
      products[0]
        ? [
            {
              productId: products[0].id,
              quantity: '1',
              unitPrice: paiseToRupeesInput(products[0].sellingPricePaise),
              discountAmount: '0',
            },
          ]
        : [{ productId: '', quantity: '1', unitPrice: '', discountAmount: '0' }]
    );
    setShowPos(true);
  }

  async function handleBarcodeAdd() {
    const code = barcodeInput.trim();
    if (!code) return;
    setError('');
    const res = await fetch(`/api/products/barcode/${encodeURIComponent(code)}`, {
      cache: 'no-store',
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || `Barcode "${code}" not found.`);
      return;
    }
    const prod = data.product as ProductOption;
    setBarcodeInput('');
    setCart((prev) => {
      const existingIdx = prev.findIndex((l) => l.productId === prod.id);
      if (existingIdx >= 0) {
        return prev.map((l, idx) =>
          idx === existingIdx ? { ...l, quantity: String(Number(l.quantity || 0) + 1) } : l
        );
      }
      const cleaned = prev.filter((l) => l.productId);
      return [
        ...cleaned,
        {
          productId: prod.id,
          quantity: '1',
          unitPrice: paiseToRupeesInput(prod.sellingPricePaise),
          discountAmount: '0',
        },
      ];
    });
  }

  function updateCartLine(idx: number, patch: Partial<CartLine>) {
    setCart((prev) =>
      prev.map((line, i) => {
        if (i !== idx) return line;
        const next = { ...line, ...patch };
        if (patch.productId && patch.unitPrice === undefined) {
          const prod = products.find((p) => p.id === patch.productId);
          if (prod) {
            next.unitPrice = paiseToRupeesInput(prod.sellingPricePaise);
          }
        }
        return next;
      })
    );
  }

  function openReturnPanel(inv: SalesInvoiceDto) {
    setError('');
    setNotice('');
    setShowPos(false);
    setReturningInvoice(inv);
    setRSettlement(inv.customerId ? 'CREDIT_ADJUSTMENT' : 'CASH');
    setRReason('');
    setRDate(new Date().toISOString().slice(0, 10));
    const defaults: Record<string, string> = {};
    for (const it of inv.items) defaults[it.id] = '';
    setRQtys(defaults);
  }

  async function handlePostSale(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    const items = cart
      .filter((l) => l.productId)
      .map((l) => ({
        productId: l.productId,
        quantity: l.quantity,
        unitPrice: l.unitPrice || undefined,
        discountAmount: l.discountAmount || '0',
      }));
    if (items.length === 0) {
      setError('Add at least one product to create an invoice.');
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/sales', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerId: fCustomerId || null,
          customerName: fCustomerName,
          customerMobile: fCustomerMobile,
          placeOfSupply: fPlaceOfSupply,
          invoiceDate: fInvoiceDate,
          isTaxInclusive: fTaxInclusive,
          paymentMethod: fPaymentMethod,
          cashPaid: fCashPaid || '0',
          bankPaid: fBankPaid || '0',
          notes: fNotes,
          idempotencyKey: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
          items,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not post sales invoice.');
        return;
      }

      setShowPos(false);
      setSelectedInvoice(data.invoice);
      setNotice(
        `Posted ${data.invoice.invoiceNumber} — ${formatINR(BigInt(data.invoice.grandTotalPaise))} (${data.invoice.paymentMethod}).`
      );
      await loadData();
      onAuditRefresh?.();
    } finally {
      setBusy(false);
    }
  }

  async function handlePostReturn(e: React.FormEvent) {
    e.preventDefault();
    if (!returningInvoice) return;
    setError('');
    setNotice('');
    const items = Object.entries(rQtys)
      .filter(([, q]) => q.trim() !== '' && Number(q) > 0)
      .map(([salesInvoiceItemId, quantity]) => ({ salesInvoiceItemId, quantity: quantity.trim() }));
    if (items.length === 0) {
      setError('Enter a return quantity for at least one line item.');
      return;
    }

    setBusy(true);
    try {
      const res = await fetch(`/api/sales/${returningInvoice.id}/return`, {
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
        setError(data.error || 'Could not post sales return.');
        return;
      }
      setNotice(
        `Posted sales return ${data.salesReturn.returnNumber} (${formatINR(BigInt(data.salesReturn.grandTotalPaise))}).`
      );
      setReturningInvoice(null);
      setSelectedInvoice(null);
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
          <Receipt className="w-4 h-4 text-blue-600" />
          <h2 className="text-sm font-bold">Sales / POS &amp; Sales Returns</h2>
        </div>
        {canBill && (
          <button
            type="button"
            onClick={openNewPos}
            className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1 hover:bg-blue-700"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Sale / POS Bill</span>
          </button>
        )}
      </div>

      {/* KPI Summary (COGS / Gross Profit strictly masked when !canProfit) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3 text-xs">
        <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800">
          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Posted Invoices</p>
          <p className="text-base font-bold tabular-nums">{summary.invoiceCount}</p>
        </div>
        <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800">
          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Net Sales (Excl. GST)</p>
          <p className="text-base font-bold tabular-nums">
            {formatINR(BigInt(summary.netSalesExGstPaise))}
          </p>
        </div>
        <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800">
          <p className="text-[11px] text-amber-700 font-medium">Net Output GST (2100)</p>
          <p className="text-base font-bold text-amber-800 tabular-nums">
            {formatINR(BigInt(summary.netOutputGstPaise))}
          </p>
        </div>
        <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800">
          <p className="text-[11px] text-green-700 font-medium">
            {canProfit ? 'Gross Profit (Rev - COGS)' : 'Sales Returns'}
          </p>
          <p className="text-base font-bold text-green-800 tabular-nums">
            {canProfit && summary.grossProfitPaise !== null
              ? formatINR(BigInt(summary.grossProfitPaise))
              : formatINR(BigInt(summary.totalReturnsPaise))}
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

      {/* POS Invoice Builder */}
      {showPos && canBill && (
        <form
          onSubmit={handlePostSale}
          className="mb-4 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 space-y-3 text-xs"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-slate-800">New Sales Invoice (POS)</h3>
            <button
              type="button"
              onClick={() => setShowPos(false)}
              className="text-slate-500 dark:text-slate-400 hover:text-slate-800"
            >
              Close
            </button>
          </div>

          {/* Barcode quick-add */}
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Barcode className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleBarcodeAdd();
                  }
                }}
                placeholder="Scan or type barcode / SKU and press Enter..."
                className="w-full border border-slate-300 dark:border-slate-700 rounded-lg pl-9 pr-3 py-2 bg-white dark:bg-slate-900"
              />
            </div>
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="px-3 py-2 rounded-lg border border-blue-200 bg-blue-50 text-blue-800 font-semibold"
            >
              Camera
            </button>
            <button
              type="button"
              onClick={handleBarcodeAdd}
              className="px-3 py-2 rounded-lg border border-blue-300 bg-blue-50 text-blue-800 font-semibold"
            >
              Add Barcode
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Sale Type:</span>
            {(['RETAIL', 'WHOLESALE'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setSaleMode(m)}
                className={`px-3 py-1 rounded-lg text-[11px] font-semibold border ${
                  saleMode === m
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {m === 'RETAIL' ? 'Retail' : 'Wholesale'}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-200">Customer</span>
              <select
                value={fCustomerId}
                onChange={(e) => {
                  const id = e.target.value;
                  setFCustomerId(id);
                  const cust = customers.find((c) => c.id === id);
                  if (cust) {
                    setFCustomerName(cust.name);
                    setFCustomerMobile(cust.mobile ?? '');
                    if (cust.state) setFPlaceOfSupply(cust.state);
                  } else {
                    setFCustomerName('');
                    setFCustomerMobile('');
                  }
                }}
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900"
              >
                <option value="">— Walk-in Customer —</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.mobile ? ` (${c.mobile})` : ''}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-200">Invoice Date</span>
              <input
                type="date"
                required
                value={fInvoiceDate}
                onChange={(e) => setFInvoiceDate(e.target.value)}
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
              <span className="font-medium text-slate-700 dark:text-slate-200">Payment Method</span>
              <select
                value={fPaymentMethod}
                onChange={(e) =>
                  setFPaymentMethod(
                    e.target.value as 'CASH' | 'UPI' | 'CARD' | 'CREDIT' | 'SPLIT' | 'PARTIAL'
                  )
                }
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900"
              >
                <option value="CASH">Cash (1001)</option>
                <option value="UPI">UPI / Bank (1010)</option>
                <option value="CARD">Card / Bank (1010)</option>
                <option value="CREDIT">Credit / Udhaar (1100)</option>
                <option value="SPLIT">Split (Cash + Bank)</option>
                <option value="PARTIAL">Partial Credit</option>
              </select>
            </label>

            {(fPaymentMethod === 'SPLIT' || fPaymentMethod === 'PARTIAL') && (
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
                  <span className="font-medium text-slate-700 dark:text-slate-200">UPI / Card / Bank (₹)</span>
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

            <label className="flex items-center gap-2 pt-4">
              <input
                type="checkbox"
                checked={fTaxInclusive}
                onChange={(e) => setFTaxInclusive(e.target.checked)}
              />
              <span className="font-medium text-slate-700 dark:text-slate-200">Prices include GST (MRP)</span>
            </label>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-700 dark:text-slate-200">Invoice Items</span>
              <button
                type="button"
                onClick={() =>
                  setCart((prev) => [
                    ...prev,
                    { productId: '', quantity: '1', unitPrice: '', discountAmount: '0' },
                  ])
                }
                className="text-blue-600 font-semibold hover:underline"
              >
                + Add Item
              </button>
            </div>
            {cart.map((line, idx) => {
              const selectedProd = products.find((p) => p.id === line.productId);
              return (
                <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                  <select
                    required
                    value={line.productId}
                    onChange={(e) => updateCartLine(idx, { productId: e.target.value })}
                    className="sm:col-span-5 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900"
                  >
                    <option value="">Select Product...</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — Stock: {formatQty(BigInt(p.currentStockMilli), p.unit)} ({p.gstRatePercent}% GST)
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    placeholder={selectedProd ? `Qty (${selectedProd.unit})` : 'Qty'}
                    value={line.quantity}
                    onChange={(e) => updateCartLine(idx, { quantity: e.target.value })}
                    className="sm:col-span-2 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900"
                  />
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="Price ₹"
                    value={line.unitPrice}
                    onChange={(e) => updateCartLine(idx, { unitPrice: e.target.value })}
                    className="sm:col-span-2 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900"
                  />
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="Disc ₹"
                    value={line.discountAmount}
                    onChange={(e) => updateCartLine(idx, { discountAmount: e.target.value })}
                    className="sm:col-span-2 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900"
                  />
                  <button
                    type="button"
                    disabled={cart.length <= 1}
                    onClick={() => setCart((prev) => prev.filter((_, i) => i !== idx))}
                    className="sm:col-span-1 p-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 disabled:opacity-40 inline-flex justify-center"
                    title="Remove item"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>

          <input
            type="text"
            value={fNotes}
            onChange={(e) => setFNotes(e.target.value)}
            placeholder="Optional invoice notes"
            className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900"
          />

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowPos(false)}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 disabled:opacity-60"
            >
              {busy ? 'Posting...' : 'Confirm & Post Invoice'}
            </button>
          </div>
        </form>
      )}

      {/* Sales Return Form */}
      {returningInvoice && canBill && (
        <form
          onSubmit={handlePostReturn}
          className="mb-4 p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-3 text-xs"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-amber-900">
              Sales Return against {returningInvoice.invoiceNumber} ({returningInvoice.customerName})
            </h3>
            <button
              type="button"
              onClick={() => setReturningInvoice(null)}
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
              <span className="font-medium">Refund / Settlement</span>
              <select
                value={rSettlement}
                onChange={(e) =>
                  setRSettlement(e.target.value as 'CASH' | 'BANK' | 'CREDIT_ADJUSTMENT')
                }
                className="mt-1 w-full border border-amber-300 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900"
              >
                {returningInvoice.customerId && (
                  <option value="CREDIT_ADJUSTMENT">Adjust Customer Receivable (1100)</option>
                )}
                <option value="CASH">Cash Refund (1001)</option>
                <option value="BANK">Bank / UPI Refund (1010)</option>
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
                placeholder="e.g. Defective item"
                className="mt-1 w-full border border-amber-300 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900"
              />
            </label>
          </div>

          <div className="space-y-1.5">
            {returningInvoice.items.map((it) => {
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
                      • Returnable: {formatQty(rem, it.unit)} @ {formatINR(BigInt(it.unitPricePaise))}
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
              {busy ? 'Posting Return...' : 'Confirm & Post Sales Return'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Day-wise Filter */}
      <div className="flex flex-col sm:flex-row gap-2 mb-3 text-xs">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by invoice number, customer name, or mobile..."
            className="w-full border border-slate-300 dark:border-slate-700 rounded-lg pl-9 pr-3 py-2 bg-white dark:bg-slate-900"
          />
        </div>
        <input
          type="date"
          aria-label="Filter by invoice date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className="border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-900"
        />
        {dateFilter && (
          <button
            type="button"
            onClick={() => setDateFilter('')}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
          >
            Clear Date
          </button>
        )}
      </div>

      {/* Day-wise Sales Summary */}
      {dailySummary.length > 0 && (
        <div className="mb-3 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-1.5 px-2.5">Date</th>
                <th className="py-1.5 px-2.5 text-right">Bills</th>
                <th className="py-1.5 px-2.5 text-right">Taxable</th>
                <th className="py-1.5 px-2.5 text-right">GST</th>
                <th className="py-1.5 px-2.5 text-right">Total</th>
                {canProfit && <th className="py-1.5 px-2.5 text-right">Gross Profit</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {dailySummary.slice(0, 7).map((d) => (
                <tr
                  key={d.date}
                  onClick={() => setDateFilter(dateFilter === d.date ? '' : d.date)}
                  className="cursor-pointer hover:bg-blue-50"
                >
                  <td className="py-1.5 px-2.5 font-medium">{d.date}</td>
                  <td className="py-1.5 px-2.5 text-right tabular-nums">{d.billCount}</td>
                  <td className="py-1.5 px-2.5 text-right tabular-nums">
                    {formatINR(BigInt(d.taxablePaise))}
                  </td>
                  <td className="py-1.5 px-2.5 text-right tabular-nums">
                    {formatINR(BigInt(d.gstPaise))}
                  </td>
                  <td className="py-1.5 px-2.5 text-right tabular-nums font-semibold">
                    {formatINR(BigInt(d.grandTotalPaise))}
                  </td>
                  {canProfit && (
                    <td className="py-1.5 px-2.5 text-right tabular-nums text-green-700 font-semibold">
                      {d.grossProfitPaise !== null ? formatINR(BigInt(d.grossProfitPaise)) : '—'}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Selected Invoice Detail */}
      {selectedInvoice && (
        <div className="mb-4 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-blue-200 text-xs space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-slate-900 dark:text-slate-100">
                {selectedInvoice.invoiceNumber} • {selectedInvoice.customerName}
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                {selectedInvoice.invoiceDate} • {selectedInvoice.paymentMethod} •{' '}
                {selectedInvoice.isInterState ? 'IGST' : 'CGST/SGST'} •{' '}
                {selectedInvoice.isTaxInclusive ? 'Tax-Inclusive' : 'Tax-Exclusive'}
                {canProfit && selectedInvoice.grossProfitPaise !== null
                  ? ` • Gross Profit: ${formatINR(BigInt(selectedInvoice.grossProfitPaise))}`
                  : ''}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => window.print()}
                className="px-2.5 py-1 rounded border border-blue-200 bg-blue-50 text-blue-800 text-[11px] font-semibold hover:bg-blue-100"
              >
                Print / PDF
              </button>
              <button
                type="button"
                onClick={() => setSelectedInvoice(null)}
                className="p-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                title="Close details"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <div className="overflow-x-auto bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left border-collapse text-[11px]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-1.5 px-2">Item</th>
                  <th className="py-1.5 px-2 text-right">Qty / Ret</th>
                  <th className="py-1.5 px-2 text-right">Disc</th>
                  <th className="py-1.5 px-2 text-right">Taxable</th>
                  <th className="py-1.5 px-2 text-right">GST</th>
                  <th className="py-1.5 px-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {selectedInvoice.items.map((it) => (
                  <tr key={it.id}>
                    <td className="py-1.5 px-2 font-medium">{it.productName}</td>
                    <td className="py-1.5 px-2 text-right tabular-nums">
                      {formatQty(BigInt(it.qtyMilli), it.unit)} / {formatQty(BigInt(it.returnedQtyMilli))}
                    </td>
                    <td className="py-1.5 px-2 text-right tabular-nums">
                      {formatINR(BigInt(it.discountPaise))}
                    </td>
                    <td className="py-1.5 px-2 text-right tabular-nums">
                      {formatINR(BigInt(it.taxablePaise))}
                    </td>
                    <td className="py-1.5 px-2 text-right tabular-nums">
                      {formatINR(BigInt(it.cgstPaise) + BigInt(it.sgstPaise) + BigInt(it.igstPaise))}
                    </td>
                    <td className="py-1.5 px-2 text-right tabular-nums font-semibold">
                      {formatINR(BigInt(it.lineTotalPaise))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {selectedInvoice.returns.length > 0 && (
            <div className="pt-1">
              <p className="font-semibold text-amber-800 mb-1">
                Returns ({selectedInvoice.returns.length}):
              </p>
              {selectedInvoice.returns.map((r) => (
                <p key={r.id} className="text-[11px] text-slate-700 dark:text-slate-200">
                  {r.returnNumber} ({r.returnDate}) — {formatINR(BigInt(r.grandTotalPaise))} via{' '}
                  {r.settlementMethod} • {r.reason}
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      {/* WhatsApp Preview */}
      {waPreview && (
        <div className="mb-4 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-emerald-900">
              WhatsApp Invoice Preview — {waPreview.recipientName}
              {waPreview.recipientPhone ? ` (+${waPreview.recipientPhone})` : ''}
            </span>
            <button
              type="button"
              onClick={() => setWaPreview(null)}
              className="text-slate-500 dark:text-slate-400 hover:text-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {waPreview.missingPhone && (
            <p className="text-[11px] text-amber-800 bg-amber-100 px-2.5 py-1.5 rounded">
              No mobile number saved for this customer. WhatsApp will open so you can pick the contact.
            </p>
          )}
          <pre className="whitespace-pre-wrap font-sans text-xs bg-white dark:bg-slate-900 border border-emerald-200 rounded-lg p-2.5 text-slate-800">
            {waPreview.messageText}
          </pre>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setWaPreview(null)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
            >
              Cancel
            </button>
            <a
              href={waPreview.url}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700 inline-flex items-center gap-1"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              Open WhatsApp
            </a>
          </div>
        </div>
      )}

      {/* Invoice History */}
      {loading ? (
        <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">Loading sales invoices...</p>
      ) : invoices.length === 0 ? (
        <div className="p-6 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-500 dark:text-slate-400">
          No sales invoices recorded yet. Click &quot;New Sale / POS Bill&quot; to start billing.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-3 font-semibold">Invoice</th>
                <th className="py-2 pr-3 font-semibold">Customer</th>
                <th className="py-2 pr-3 font-semibold">Payment</th>
                <th className="py-2 pr-3 font-semibold text-right">Total</th>
                <th className="py-2 pr-3 font-semibold text-right">Due</th>
                <th className="py-2 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {invoices.map((inv) => (
                <tr key={inv.id} className="hover:bg-slate-50 dark:bg-slate-800">
                  <td className="py-2.5 pr-3">
                    <p className="font-mono font-semibold text-slate-900 dark:text-slate-100">{inv.invoiceNumber}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">{inv.invoiceDate}</p>
                  </td>
                  <td className="py-2.5 pr-3">{inv.customerName}</td>
                  <td className="py-2.5 pr-3">
                    <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-800">
                      {inv.paymentMethod}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">
                    {formatINR(BigInt(inv.grandTotalPaise))}
                  </td>
                  <td className="py-2.5 pr-3 text-right tabular-nums text-amber-800">
                    {formatINR(BigInt(inv.creditDuePaise))}
                  </td>
                  <td className="py-2.5 text-right whitespace-nowrap space-x-1">
                    <button
                      type="button"
                      onClick={() => setSelectedInvoice(inv)}
                      className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <Eye className="w-3 h-3" />
                      Details
                    </button>
                    <button
                      type="button"
                      disabled={waLoading}
                      onClick={() => openWhatsAppPreview(inv.id)}
                      className="px-2 py-1 rounded border border-emerald-200 bg-emerald-50 text-emerald-800 text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <MessageCircle className="w-3 h-3" />
                      WhatsApp
                    </button>
                    {canBill && inv.status === 'POSTED' && (
                      <button
                        type="button"
                        onClick={() => openReturnPanel(inv)}
                        className="px-2 py-1 rounded border border-amber-200 bg-amber-50 text-amber-800 text-[11px] font-semibold inline-flex items-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Return
                      </button>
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
        title="Scan Barcode for POS"
        onClose={() => setScannerOpen(false)}
        onDetected={(code) => {
          setBarcodeInput(code);
          void fetch(`/api/products/barcode/${encodeURIComponent(code)}`)
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => {
              if (d?.product) {
                setCart((prev) => {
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
                    unitPrice: paiseToRupeesInput(BigInt(d.product.sellingPricePaise)),
                    discountAmount: '0',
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
