'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, Building2, MessageCircle, Pencil, Plus, Search, Users, X } from 'lucide-react';
import { formatINR, formatPartyBalance, paiseToRupeesInput } from '@/lib/format';
import { hasPermission } from '@/lib/permissions';
import { PARTY_TYPES } from '@/lib/validation';

interface PartyDto {
  id: string;
  shopId: string;
  partyType: 'CUSTOMER' | 'SUPPLIER' | 'BOTH';
  name: string;
  businessName: string | null;
  mobile: string | null;
  email: string | null;
  address: string | null;
  state: string | null;
  gstin: string | null;
  creditLimitPaise: string | null;
  paymentTermsDays: number;
  notes: string | null;
  openingBalancePaise: string | null;
  openingBalanceDate: string | null;
  currentBalancePaise: string | null;
  balanceDirection: 'RECEIVABLE' | 'PAYABLE' | 'SETTLED' | null;
}

interface PartySummaryDto {
  totalContacts: number;
  customerCount: number;
  supplierCount: number;
  totalReceivablePaise: string | null;
  totalPayablePaise: string | null;
}

interface LedgerEntryDto {
  id: string;
  entryType: string;
  voucherNo: string;
  entryDate: string;
  description: string;
  partyAccountCode: string;
  offsetAccountCode: string;
  partyDebitPaise: string;
  partyCreditPaise: string;
  offsetDebitPaise: string;
  offsetCreditPaise: string;
  runningBalancePaise: string;
  isReversed: boolean;
}

interface PartyLedgerResponseDto {
  party: {
    id: string;
    name: string;
    businessName: string | null;
    partyType: string;
    mobile: string | null;
    gstin: string | null;
    address: string | null;
    state: string | null;
    currentBalancePaise: string;
    balanceDirection: 'RECEIVABLE' | 'PAYABLE' | 'SETTLED';
  };
  accountingCheck: {
    totalVoucherDebitPaise: string;
    totalVoucherCreditPaise: string;
    isBalanced: boolean;
  };
  entries: LedgerEntryDto[];
}

interface PartiesAndLedgerSectionProps {
  shopId: string;
  role: string;
  onAuditRefresh?: () => void;
}

export default function PartiesAndLedgerSection({
  shopId,
  role,
  onAuditRefresh,
}: PartiesAndLedgerSectionProps) {
  const canRead = hasPermission(role, 'PARTY_READ');
  const canManage = hasPermission(role, 'PARTY_MANAGE');
  const canViewLedger = hasPermission(role, 'PARTY_LEDGER_READ');

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [parties, setParties] = useState<PartyDto[]>([]);
  const [summary, setSummary] = useState<PartySummaryDto>({
    totalContacts: 0,
    customerCount: 0,
    supplierCount: 0,
    totalReceivablePaise: null,
    totalPayablePaise: null,
  });

  // Search & filters
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'CUSTOMER' | 'SUPPLIER' | 'BOTH'>('ALL');
  const [balanceFilter, setBalanceFilter] = useState<'ALL' | 'RECEIVABLE' | 'PAYABLE' | 'SETTLED'>(
    'ALL'
  );
  const [waLoading, setWaLoading] = useState(false);
  const [waPreview, setWaPreview] = useState<{
    messageText: string;
    recipientName: string;
    url: string;
    recipientPhone: string | null;
    missingPhone: boolean;
  } | null>(null);

  async function openWhatsAppPreview(
    kind: 'CUSTOMER_REMINDER' | 'SUPPLIER_REMINDER',
    partyId: string
  ) {
    setWaLoading(true);
    try {
      const res = await fetch('/api/whatsapp/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, partyId }),
      });
      const data = await res.json();
      if (res.ok) {
        setWaPreview(data);
      }
    } finally {
      setWaLoading(false);
    }
  }

  // Add / Edit form state
  const [showForm, setShowForm] = useState(false);
  const [editingParty, setEditingParty] = useState<PartyDto | null>(null);
  const [fType, setFType] = useState<'CUSTOMER' | 'SUPPLIER' | 'BOTH'>('CUSTOMER');
  const [fName, setFName] = useState('');
  const [fBusinessName, setFBusinessName] = useState('');
  const [fMobile, setFMobile] = useState('');
  const [fEmail, setFEmail] = useState('');
  const [fAddress, setFAddress] = useState('');
  const [fState, setFState] = useState('');
  const [fGstin, setFGstin] = useState('');
  const [fCreditLimit, setFCreditLimit] = useState('0');
  const [fPaymentTerms, setFPaymentTerms] = useState('0');
  const [fNotes, setFNotes] = useState('');
  const [fObAmount, setFObAmount] = useState('0');
  const [fObDirection, setFObDirection] = useState<'NONE' | 'RECEIVABLE' | 'PAYABLE'>('NONE');
  const [fObDate, setFObDate] = useState(() => new Date().toISOString().slice(0, 10));

  // Ledger viewer
  const [ledgerData, setLedgerData] = useState<PartyLedgerResponseDto | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  const loadParties = useCallback(async () => {
    if (!canRead) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('q', search.trim());
      if (typeFilter !== 'ALL') params.set('type', typeFilter);
      if (balanceFilter !== 'ALL') params.set('balance', balanceFilter);

      const res = await fetch(`/api/parties?${params.toString()}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not load contacts.');
      } else {
        setParties(data.parties ?? []);
        setSummary(
          data.summary ?? {
            totalContacts: 0,
            customerCount: 0,
            supplierCount: 0,
            totalReceivablePaise: null,
            totalPayablePaise: null,
          }
        );
      }
    } finally {
      setLoading(false);
    }
  }, [canRead, search, typeFilter, balanceFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadParties();
    }, 150);
    return () => clearTimeout(timer);
  }, [shopId, loadParties]);

  async function openLedger(partyId: string) {
    if (!canViewLedger) return;
    setError('');
    setLedgerLoading(true);
    try {
      const res = await fetch(`/api/parties/${partyId}/ledger`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not load contact ledger.');
        return;
      }
      setLedgerData(data);
    } finally {
      setLedgerLoading(false);
    }
  }

  function openAddForm(defaultType: 'CUSTOMER' | 'SUPPLIER' | 'BOTH' = 'CUSTOMER') {
    setError('');
    setNotice('');
    setEditingParty(null);
    setFType(defaultType);
    setFName('');
    setFBusinessName('');
    setFMobile('');
    setFEmail('');
    setFAddress('');
    setFState('');
    setFGstin('');
    setFCreditLimit('0');
    setFPaymentTerms('0');
    setFNotes('');
    setFObAmount('0');
    setFObDirection('NONE');
    setFObDate(new Date().toISOString().slice(0, 10));
    setShowForm(true);
  }

  function openEditForm(p: PartyDto) {
    setError('');
    setNotice('');
    setEditingParty(p);
    setFType(p.partyType);
    setFName(p.name);
    setFBusinessName(p.businessName || '');
    setFMobile(p.mobile || '');
    setFEmail(p.email || '');
    setFAddress(p.address || '');
    setFState(p.state || '');
    setFGstin(p.gstin || '');
    setFCreditLimit(
      p.creditLimitPaise !== null ? paiseToRupeesInput(p.creditLimitPaise) : '0'
    );
    setFPaymentTerms(String(p.paymentTermsDays ?? 0));
    setFNotes(p.notes || '');

    const obVal = p.openingBalancePaise !== null ? BigInt(p.openingBalancePaise) : 0n;
    if (obVal > 0n) {
      setFObAmount(paiseToRupeesInput(obVal));
      setFObDirection('RECEIVABLE');
    } else if (obVal < 0n) {
      setFObAmount(paiseToRupeesInput(obVal));
      setFObDirection('PAYABLE');
    } else {
      setFObAmount('0');
      setFObDirection('NONE');
    }
    setFObDate(p.openingBalanceDate || new Date().toISOString().slice(0, 10));
    setShowForm(true);
  }

  async function handleSaveParty(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        partyType: fType,
        name: fName,
        businessName: fBusinessName,
        mobile: fMobile,
        email: fEmail,
        address: fAddress,
        state: fState,
        gstin: fGstin,
        paymentTermsDays: Number(fPaymentTerms || 0),
        notes: fNotes,
      };
      if (canViewLedger) {
        payload.creditLimit = fCreditLimit || '0';
        payload.openingBalanceAmount = fObAmount || '0';
        payload.openingBalanceDirection = Number(fObAmount || 0) === 0 ? 'NONE' : fObDirection;
        payload.openingBalanceDate = fObDate;
      }

      const url = editingParty ? `/api/parties/${editingParty.id}` : '/api/parties';
      const method = editingParty ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not save contact.');
        return;
      }

      const savedId = data.party.id as string;
      setShowForm(false);
      setEditingParty(null);
      setNotice(
        editingParty
          ? `Updated contact "${data.party.name}".`
          : `Added ${data.party.partyType.toLowerCase()} "${data.party.name}".`
      );
      await loadParties();
      if (ledgerData && ledgerData.party.id === savedId && canViewLedger) {
        await openLedger(savedId);
      }
      onAuditRefresh?.();
    } finally {
      setBusy(false);
    }
  }

  if (!canRead) return null;

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-blue-600" />
          <h2 className="text-sm font-bold">Customers, Suppliers &amp; Ledgers</h2>
        </div>
        {canManage && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openAddForm('SUPPLIER')}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1 hover:bg-slate-50 dark:bg-slate-800"
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>Add Supplier</span>
            </button>
            <button
              type="button"
              onClick={() => openAddForm('CUSTOMER')}
              className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1 hover:bg-blue-700"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Customer</span>
            </button>
          </div>
        )}
      </div>

      {/* Clickable KPI Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mb-3">
        <button
          type="button"
          onClick={() => {
            setTypeFilter('ALL');
            setBalanceFilter('ALL');
          }}
          className={`text-left p-2.5 rounded-lg border transition ${
            typeFilter === 'ALL' && balanceFilter === 'ALL'
              ? 'border-blue-500 bg-blue-50'
              : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100'
          }`}
        >
          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">All Contacts</p>
          <p className="text-base font-bold text-slate-900 dark:text-slate-100">{summary.totalContacts}</p>
        </button>

        <button
          type="button"
          onClick={() => setTypeFilter(typeFilter === 'CUSTOMER' ? 'ALL' : 'CUSTOMER')}
          className={`text-left p-2.5 rounded-lg border transition ${
            typeFilter === 'CUSTOMER'
              ? 'border-blue-500 bg-blue-50'
              : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100'
          }`}
        >
          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Customers</p>
          <p className="text-base font-bold text-slate-900 dark:text-slate-100">{summary.customerCount}</p>
        </button>

        <button
          type="button"
          onClick={() => setTypeFilter(typeFilter === 'SUPPLIER' ? 'ALL' : 'SUPPLIER')}
          className={`text-left p-2.5 rounded-lg border transition ${
            typeFilter === 'SUPPLIER'
              ? 'border-blue-500 bg-blue-50'
              : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100'
          }`}
        >
          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Suppliers</p>
          <p className="text-base font-bold text-slate-900 dark:text-slate-100">{summary.supplierCount}</p>
        </button>

        <button
          type="button"
          onClick={() =>
            canViewLedger &&
            setBalanceFilter(balanceFilter === 'RECEIVABLE' ? 'ALL' : 'RECEIVABLE')
          }
          className={`text-left p-2.5 rounded-lg border transition ${
            balanceFilter === 'RECEIVABLE'
              ? 'border-green-500 bg-green-50'
              : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100'
          }`}
        >
          <p className="text-[11px] text-green-700 font-medium">To Receive (DR)</p>
          <p className="text-base font-bold text-green-800">
            {summary.totalReceivablePaise !== null
              ? formatINR(BigInt(summary.totalReceivablePaise))
              : 'Hidden'}
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            canViewLedger && setBalanceFilter(balanceFilter === 'PAYABLE' ? 'ALL' : 'PAYABLE')
          }
          className={`text-left p-2.5 rounded-lg border transition ${
            balanceFilter === 'PAYABLE'
              ? 'border-amber-500 bg-amber-50'
              : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100'
          }`}
        >
          <p className="text-[11px] text-amber-700 font-medium">To Pay (CR)</p>
          <p className="text-base font-bold text-amber-800">
            {summary.totalPayablePaise !== null
              ? formatINR(BigInt(summary.totalPayablePaise))
              : 'Hidden'}
          </p>
        </button>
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

      {/* Add / Edit Contact Form */}
      {showForm && canManage && (
        <form
          onSubmit={handleSaveParty}
          className="mb-4 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-800">
              {editingParty ? `Edit Contact: ${editingParty.name}` : 'New Customer / Supplier'}
            </h3>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingParty(null);
              }}
              className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800"
            >
              Close
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-200">Contact Type *</span>
              <select
                value={fType}
                onChange={(e) => setFType(e.target.value as 'CUSTOMER' | 'SUPPLIER' | 'BOTH')}
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-900"
              >
                {PARTY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t === 'CUSTOMER'
                      ? 'Customer'
                      : t === 'SUPPLIER'
                      ? 'Supplier'
                      : 'Both (Customer & Supplier)'}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-200">Contact Name *</span>
              <input
                type="text"
                required
                value={fName}
                onChange={(e) => setFName(e.target.value)}
                placeholder="e.g. Ramesh Patil"
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-900"
              />
            </label>

            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-200">Business / Shop Name</span>
              <input
                type="text"
                value={fBusinessName}
                onChange={(e) => setFBusinessName(e.target.value)}
                placeholder="e.g. Patil Distributors"
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-900"
              />
            </label>

            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-200">Mobile (10 digits)</span>
              <input
                type="tel"
                value={fMobile}
                onChange={(e) => setFMobile(e.target.value)}
                placeholder="9876543210"
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-900"
              />
            </label>

            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-200">Email</span>
              <input
                type="email"
                value={fEmail}
                onChange={(e) => setFEmail(e.target.value)}
                placeholder="ramesh@example.com"
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-900"
              />
            </label>

            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-200">GSTIN (15 characters)</span>
              <input
                type="text"
                value={fGstin}
                onChange={(e) => setFGstin(e.target.value.toUpperCase())}
                placeholder="27ABCDE1234F1Z5"
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-900 uppercase"
              />
            </label>

            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-200">State</span>
              <input
                type="text"
                value={fState}
                onChange={(e) => setFState(e.target.value)}
                placeholder="e.g. Maharashtra"
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-900"
              />
            </label>

            <label className="block sm:col-span-2">
              <span className="font-medium text-slate-700 dark:text-slate-200">Address</span>
              <input
                type="text"
                value={fAddress}
                onChange={(e) => setFAddress(e.target.value)}
                placeholder="Shop / Street / City / PIN"
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-900"
              />
            </label>

            {canViewLedger && (
              <>
                <label className="block">
                  <span className="font-medium text-slate-700 dark:text-slate-200">Opening Balance (₹)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={fObAmount}
                    onChange={(e) => {
                      const v = e.target.value;
                      setFObAmount(v);
                      if (Number(v) > 0 && fObDirection === 'NONE') {
                        setFObDirection(fType === 'SUPPLIER' ? 'PAYABLE' : 'RECEIVABLE');
                      }
                    }}
                    placeholder="0.00"
                    className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-900"
                  />
                </label>

                <label className="block">
                  <span className="font-medium text-slate-700 dark:text-slate-200">Balance Type (DR/CR)</span>
                  <select
                    value={fObDirection}
                    onChange={(e) =>
                      setFObDirection(e.target.value as 'NONE' | 'RECEIVABLE' | 'PAYABLE')
                    }
                    className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-900"
                  >
                    <option value="NONE">Zero / None</option>
                    <option value="RECEIVABLE">To Receive (DR - Receivable)</option>
                    <option value="PAYABLE">To Pay (CR - Payable)</option>
                  </select>
                </label>

                <label className="block">
                  <span className="font-medium text-slate-700 dark:text-slate-200">Opening Date</span>
                  <input
                    type="date"
                    value={fObDate}
                    onChange={(e) => setFObDate(e.target.value)}
                    className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-900"
                  />
                </label>

                <label className="block">
                  <span className="font-medium text-slate-700 dark:text-slate-200">Credit Limit (₹)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={fCreditLimit}
                    onChange={(e) => setFCreditLimit(e.target.value)}
                    placeholder="0"
                    className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-900"
                  />
                </label>
              </>
            )}

            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-200">Credit Days</span>
              <input
                type="number"
                min={0}
                max={365}
                value={fPaymentTerms}
                onChange={(e) => setFPaymentTerms(e.target.value)}
                placeholder="0"
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-900"
              />
            </label>

            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-200">Notes</span>
              <input
                type="text"
                value={fNotes}
                onChange={(e) => setFNotes(e.target.value)}
                placeholder="Optional note"
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-900"
              />
            </label>
          </div>

          {editingParty && canViewLedger && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Note: Changing an opening balance creates a balanced reversal entry and a new opening entry in the contact ledger (never silently overwritten).
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingParty(null);
              }}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-60"
            >
              {busy ? 'Saving...' : editingParty ? 'Save Contact' : 'Create Contact'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Filter Row */}
      <div className="flex flex-col sm:flex-row gap-2 mb-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by contact name, business name, mobile, or GSTIN..."
            className="w-full border border-slate-300 dark:border-slate-700 rounded-lg pl-9 pr-3 py-2 text-xs bg-white dark:bg-slate-900"
          />
        </div>
        <select
          aria-label="Filter contacts by type"
          value={typeFilter}
          onChange={(e) =>
            setTypeFilter(e.target.value as 'ALL' | 'CUSTOMER' | 'SUPPLIER' | 'BOTH')
          }
          className="border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs bg-white dark:bg-slate-900"
        >
          <option value="ALL">All Types</option>
          <option value="CUSTOMER">Customers</option>
          <option value="SUPPLIER">Suppliers</option>
          <option value="BOTH">Both Only</option>
        </select>
        {canViewLedger && (
          <select
            aria-label="Filter contacts by balance"
            value={balanceFilter}
            onChange={(e) =>
              setBalanceFilter(
                e.target.value as 'ALL' | 'RECEIVABLE' | 'PAYABLE' | 'SETTLED'
              )
            }
            className="border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs bg-white dark:bg-slate-900"
          >
            <option value="ALL">All Balances</option>
            <option value="RECEIVABLE">Receivable (DR)</option>
            <option value="PAYABLE">Payable (CR)</option>
            <option value="SETTLED">Settled (₹0)</option>
          </select>
        )}
      </div>

      {/* Inline Ledger Statement Panel */}
      {(ledgerLoading || ledgerData) && canViewLedger && (
        <div className="mb-4 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-blue-200">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div>
              <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                Ledger Statement:{' '}
                {ledgerData
                  ? `${ledgerData.party.name}${ledgerData.party.businessName ? ` (${ledgerData.party.businessName})` : ''}`
                  : 'Loading...'}
              </h3>
              {ledgerData && (
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  {ledgerData.party.partyType}
                  {ledgerData.party.mobile ? ` • ${ledgerData.party.mobile}` : ''}
                  {ledgerData.party.gstin ? ` • GSTIN: ${ledgerData.party.gstin}` : ''}
                  {' • '}
                  Double-Entry Check:{' '}
                  <span
                    className={
                      ledgerData.accountingCheck.isBalanced
                        ? 'text-green-700 font-semibold'
                        : 'text-red-700 font-semibold'
                    }
                  >
                    {ledgerData.accountingCheck.isBalanced
                      ? `Balanced (DR = CR = ${formatINR(BigInt(ledgerData.accountingCheck.totalVoucherDebitPaise))})`
                      : 'Unbalanced'}
                  </span>
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              {ledgerData && (
                <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-800">
                  Outstanding: {formatPartyBalance(ledgerData.party.currentBalancePaise).text}
                </span>
              )}
              <button
                type="button"
                onClick={() => setLedgerData(null)}
                className="p-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:text-slate-100"
                title="Close ledger"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {ledgerLoading ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-2">Loading ledger entries...</p>
          ) : ledgerData && ledgerData.entries.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
              No ledger entries yet for this contact (zero opening balance). Sales, purchases, and payments will appear here in Stage 3.
            </p>
          ) : ledgerData ? (
            <div className="overflow-x-auto bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800">
                    <th className="py-2 px-2.5 font-semibold">Date</th>
                    <th className="py-2 px-2.5 font-semibold">Voucher</th>
                    <th className="py-2 px-2.5 font-semibold">Type &amp; Accounts</th>
                    <th className="py-2 px-2.5 font-semibold">Particulars</th>
                    <th className="py-2 px-2.5 font-semibold text-right">Debit (DR)</th>
                    <th className="py-2 px-2.5 font-semibold text-right">Credit (CR)</th>
                    <th className="py-2 px-2.5 font-semibold text-right">Running Bal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {ledgerData.entries.map((entry) => {
                    const dr = BigInt(entry.partyDebitPaise);
                    const cr = BigInt(entry.partyCreditPaise);
                    const bal = formatPartyBalance(entry.runningBalancePaise);
                    return (
                      <tr key={entry.id} className={entry.isReversed ? 'opacity-60' : ''}>
                        <td className="py-2 px-2.5 text-slate-600 dark:text-slate-300">{entry.entryDate}</td>
                        <td className="py-2 px-2.5 font-mono text-[11px]">{entry.voucherNo}</td>
                        <td className="py-2 px-2.5">
                          <span className="font-semibold text-slate-800">{entry.entryType}</span>
                          <span className="block text-[10px] text-slate-400">
                            Party {entry.partyAccountCode} ↔ Offset {entry.offsetAccountCode}
                            {entry.isReversed ? ' (Reversed)' : ''}
                          </span>
                        </td>
                        <td className="py-2 px-2.5 text-slate-700 dark:text-slate-200">{entry.description}</td>
                        <td className="py-2 px-2.5 text-right text-slate-800">
                          {dr > 0n ? formatINR(dr) : '—'}
                        </td>
                        <td className="py-2 px-2.5 text-right text-slate-800">
                          {cr > 0n ? formatINR(cr) : '—'}
                        </td>
                        <td className="py-2 px-2.5 text-right font-semibold text-slate-900 dark:text-slate-100">
                          {bal.text}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      )}

      {/* Contacts Table */}
      {loading ? (
        <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">Loading customers &amp; suppliers...</p>
      ) : parties.length === 0 ? (
        <div className="p-6 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-500 dark:text-slate-400">
          {summary.totalContacts === 0 && !search && typeFilter === 'ALL'
            ? 'No customers or suppliers added yet. Click "Add Customer" or "Add Supplier" to begin.'
            : 'No contacts match the current search or filter.'}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-3 font-semibold">Contact &amp; Business</th>
                <th className="py-2 pr-3 font-semibold">Type</th>
                <th className="py-2 pr-3 font-semibold">Mobile / GSTIN</th>
                {canViewLedger && (
                  <>
                    <th className="py-2 pr-3 font-semibold text-right">Opening</th>
                    <th className="py-2 pr-3 font-semibold text-right">Outstanding</th>
                  </>
                )}
                {(canViewLedger || canManage) && (
                  <th className="py-2 font-semibold text-right">Actions</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {parties.map((p) => {
                const ob =
                  p.openingBalancePaise !== null
                    ? formatPartyBalance(p.openingBalancePaise)
                    : null;
                const bal =
                  p.currentBalancePaise !== null
                    ? formatPartyBalance(p.currentBalancePaise)
                    : null;
                return (
                  <tr key={p.id} className="hover:bg-slate-50 dark:bg-slate-800">
                    <td className="py-2.5 pr-3">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">{p.name}</p>
                      {(p.businessName || p.state) && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {p.businessName || ''}
                          {p.businessName && p.state ? ' • ' : ''}
                          {p.state || ''}
                        </p>
                      )}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          p.partyType === 'CUSTOMER'
                            ? 'bg-blue-100 text-blue-800'
                            : p.partyType === 'SUPPLIER'
                            ? 'bg-purple-100 text-purple-800'
                            : 'bg-slate-200 text-slate-800'
                        }`}
                      >
                        {p.partyType === 'BOTH'
                          ? 'Both'
                          : p.partyType === 'CUSTOMER'
                          ? 'Customer'
                          : 'Supplier'}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-200">
                      <p>{p.mobile || '—'}</p>
                      {p.gstin && (
                        <p className="text-[11px] text-slate-400 font-mono">{p.gstin}</p>
                      )}
                    </td>
                    {canViewLedger && ob && bal && (
                      <>
                        <td className="py-2.5 pr-3 text-right text-slate-600 dark:text-slate-300">{ob.text}</td>
                        <td className="py-2.5 pr-3 text-right font-semibold">
                          <span
                            className={
                              bal.direction === 'RECEIVABLE'
                                ? 'text-green-700'
                                : bal.direction === 'PAYABLE'
                                ? 'text-amber-700'
                                : 'text-slate-600 dark:text-slate-300'
                            }
                          >
                            {bal.text}
                          </span>
                        </td>
                      </>
                    )}
                    {(canViewLedger || canManage) && (
                      <td className="py-2.5 text-right whitespace-nowrap space-x-1.5">
                        {canViewLedger && (
                          <button
                            type="button"
                            onClick={() => openLedger(p.id)}
                            className="px-2 py-1 rounded border border-blue-200 bg-blue-50 text-blue-800 text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-blue-100"
                          >
                            <BookOpen className="w-3 h-3" />
                            Ledger
                          </button>
                        )}
                        {canViewLedger &&
                          bal &&
                          (bal.direction === 'RECEIVABLE' || bal.direction === 'PAYABLE') && (
                            <button
                              type="button"
                              disabled={waLoading}
                              onClick={() =>
                                openWhatsAppPreview(
                                  bal.direction === 'RECEIVABLE'
                                    ? 'CUSTOMER_REMINDER'
                                    : 'SUPPLIER_REMINDER',
                                  p.id
                                )
                              }
                              className="px-2 py-1 rounded border border-emerald-200 bg-emerald-50 text-emerald-800 text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-emerald-100"
                            >
                              <MessageCircle className="w-3 h-3" />
                              WhatsApp
                            </button>
                          )}
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => openEditForm(p)}
                            className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-slate-100"
                          >
                            <Pencil className="w-3 h-3" />
                            Edit
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {waPreview && (
        <div className="mt-4 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-emerald-900">
              WhatsApp Reminder Preview — {waPreview.recipientName}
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
              No mobile number saved for this party. WhatsApp will open so you can pick the contact.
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
    </section>
  );
}
