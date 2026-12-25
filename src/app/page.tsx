'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Store, ShieldCheck, Users, LogOut, UserPlus, Sparkles } from 'lucide-react';
import { getRoleDescription, hasPermission, SHOP_ROLES } from '@/lib/permissions';
import ProductCatalogueSection from '@/components/ProductCatalogueSection';
import PartiesAndLedgerSection from '@/components/PartiesAndLedgerSection';
import PurchasesSection from '@/components/PurchasesSection';
import SalesPosSection from '@/components/SalesPosSection';
import ExpensesSection from '@/components/ExpensesSection';
import PaymentsSection from '@/components/PaymentsSection';
import ReportsSection from '@/components/ReportsSection';
import VoiceAssistantSection from '@/components/VoiceAssistantSection';

interface UserDto {
  id: string;
  fullName: string;
  email: string;
  mobile: string;
}

interface ShopDto {
  id: string;
  name: string;
  category: string;
  state: string;
  gstin: string | null;
  costingMethod: string;
  language: string;
}

interface MemberDto {
  id: string;
  role: string;
  user: UserDto;
}

interface AuditDto {
  id: string;
  action: string;
  entityType: string;
  createdAt: string;
  actorUser: { fullName: string };
}

export default function HomePage() {
  const [loading, setLoading] = useState(true);
  const [dataRefreshKey, setDataRefreshKey] = useState(0);
  const [user, setUser] = useState<UserDto | null>(null);
  const [shop, setShop] = useState<ShopDto | null>(null);
  const [role, setRole] = useState<string>('');
  const [members, setMembers] = useState<MemberDto[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditDto[]>([]);

  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Auth fields
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Shop setup fields
  const [shopName, setShopName] = useState('');
  const [shopState, setShopState] = useState('Maharashtra');
  const [shopCategory, setShopCategory] = useState('Grocery & Kirana');
  const [gstin, setGstin] = useState('');
  const [costingMethod, setCostingMethod] = useState<'FIFO' | 'WEIGHTED_AVERAGE'>('FIFO');
  const [language, setLanguage] = useState('hi');

  // Add staff fields
  const [showStaffForm, setShowStaffForm] = useState(false);
  const [sName, setSName] = useState('');
  const [sMobile, setSMobile] = useState('');
  const [sEmail, setSEmail] = useState('');
  const [sPass, setSPass] = useState('');
  const [sRole, setSRole] = useState('CASHIER');

  const loadState = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const me = await (await fetch('/api/auth/me', { cache: 'no-store' })).json();
      if (!me.user) {
        setUser(null);
        setShop(null);
        return;
      }
      setUser(me.user);
      if (!me.shop) {
        setShop(null);
        return;
      }
      const res = await fetch('/api/shop', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setShop(data.shop);
        setRole(data.membership.role);
        setMembers(data.members ?? []);
        setAuditLogs(data.auditLogs ?? []);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  const handleAssistantDataChanged = useCallback(() => {
    setDataRefreshKey((k) => k + 1);
    void loadState(true);
  }, [loadState]);

  useEffect(() => {
    loadState();
  }, [loadState]);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const endpoint = authTab === 'login' ? '/api/auth/login' : '/api/auth/register';
      const payload =
        authTab === 'login' ? { email, password } : { fullName, mobile, email, password };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Authentication failed.');
        return;
      }
      await loadState();
    } finally {
      setBusy(false);
    }
  };

  const handleCreateShop = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await fetch('/api/shop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: shopName,
          category: shopCategory,
          state: shopState,
          gstin,
          costingMethod,
          language,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not create shop.');
        return;
      }
      await loadState();
    } finally {
      setBusy(false);
    }
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await fetch('/api/staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: sName,
          mobile: sMobile,
          email: sEmail,
          password: sPass,
          role: sRole,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not add staff.');
        return;
      }
      setSName('');
      setSMobile('');
      setSEmail('');
      setSPass('');
      setShowStaffForm(false);
      await loadState();
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-sm text-slate-600">Loading Growth Ledger AI...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-slate-50">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 flex flex-col gap-4 shadow-sm">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-blue-600 text-white flex items-center justify-center">
              <Store className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold">Growth Ledger AI</h1>
              <p className="text-xs text-slate-500">Stage 1 • Secure Shop Account</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1 bg-slate-100 p-1 rounded-lg text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setAuthTab('login');
                setError('');
              }}
              className={`py-2 rounded-md ${authTab === 'login' ? 'bg-white shadow-sm text-blue-600' : 'text-slate-600'}`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthTab('register');
                setError('');
              }}
              className={`py-2 rounded-md ${authTab === 'register' ? 'bg-white shadow-sm text-blue-600' : 'text-slate-600'}`}
            >
              Create Account
            </button>
          </div>

          {error && (
            <div role="alert" className="p-2.5 rounded bg-red-50 text-red-700 text-xs font-semibold">
              {error}
            </div>
          )}

          <form onSubmit={handleAuth} className="flex flex-col gap-3 text-xs">
            {authTab === 'register' && (
              <>
                <input
                  type="text"
                  required
                  placeholder="Full Name (e.g. Rajesh Sharma)"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2.5"
                />
                <input
                  type="tel"
                  required
                  placeholder="10-digit Mobile (e.g. 9820451230)"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2.5"
                />
              </>
            )}
            <input
              type="email"
              required
              placeholder="Email Address"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2.5"
            />
            <input
              type="password"
              required
              minLength={authTab === 'register' ? 8 : 1}
              placeholder={authTab === 'register' ? 'Password (8+ characters)' : 'Password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2.5"
            />
            <button
              type="submit"
              disabled={busy}
              className="py-2.5 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 disabled:opacity-50"
            >
              {busy ? 'Please wait...' : authTab === 'login' ? 'Sign In' : 'Create Account'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (!shop) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-slate-50">
        <form
          onSubmit={handleCreateShop}
          className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-6 flex flex-col gap-4 shadow-sm text-xs"
        >
          <div>
            <h1 className="text-lg font-bold">Set Up Your Shop</h1>
            <p className="text-slate-500">
              Welcome, {user.fullName}. Your shop data will be strictly isolated from all other businesses.
            </p>
          </div>
          {error && (
            <div role="alert" className="p-2.5 rounded bg-red-50 text-red-700 font-semibold">
              {error}
            </div>
          )}
          <input
            type="text"
            required
            placeholder="Shop Name (e.g. Shree General Store)"
            value={shopName}
            onChange={(e) => setShopName(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2.5"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              placeholder="Category (e.g. Grocery & Kirana)"
              value={shopCategory}
              onChange={(e) => setShopCategory(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2.5"
            />
            <input
              type="text"
              required
              placeholder="State (e.g. Maharashtra)"
              value={shopState}
              onChange={(e) => setShopState(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2.5"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              value={costingMethod}
              onChange={(e) => setCostingMethod(e.target.value as 'FIFO' | 'WEIGHTED_AVERAGE')}
              className="rounded-lg border border-slate-300 px-3 py-2.5"
            >
              <option value="FIFO">Inventory Policy: FIFO</option>
              <option value="WEIGHTED_AVERAGE">Inventory Policy: Weighted Average</option>
            </select>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2.5"
            >
              <option value="hi">Preferred Voice: Hindi / Hinglish</option>
              <option value="en">Preferred Voice: English</option>
              <option value="mr">Marathi</option>
              <option value="gu">Gujarati</option>
              <option value="ta">Tamil</option>
              <option value="te">Telugu</option>
              <option value="bn">Bengali</option>
            </select>
          </div>
          <input
            type="text"
            maxLength={15}
            placeholder="GSTIN (optional, 15 characters)"
            value={gstin}
            onChange={(e) => setGstin(e.target.value.toUpperCase())}
            className="rounded-lg border border-slate-300 px-3 py-2.5 font-mono uppercase"
          />
          <button
            type="submit"
            disabled={busy}
            className="py-2.5 rounded-lg bg-blue-600 text-white font-semibold"
          >
            {busy ? 'Creating Shop...' : 'Launch My Shop'}
          </button>
        </form>
      </div>
    );
  }

  const canManageStaff = hasPermission(role, 'STAFF_MANAGE');

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between sticky top-0 z-10">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center">
            <Store className="w-4 h-4" />
          </div>
          <div>
            <p className="text-sm font-bold">{shop.name}</p>
            <p className="text-xs text-slate-500">
              {user.fullName} • {role} • {shop.costingMethod}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={async () => {
            await fetch('/api/auth/logout', { method: 'POST' });
            await loadState();
          }}
          className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out</span>
        </button>
      </header>

      <main className="max-w-4xl mx-auto p-4 flex flex-col gap-4">
        {/* Stage 1 Status + Active AI Voice Assistant */}
        <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-green-100 text-green-800 text-[11px] font-semibold">
              Milestones 1–4 Active — Core Ledger, Inventory, POS &amp; AI Voice Assistant
            </span>
            <h1 className="text-base font-bold mt-1">
              {shop.name} ({shop.state})
            </h1>
            <p className="text-xs text-slate-600">
              17-account GL • {shop.costingMethod} • 13 business-agent roles on 1 shared model.
            </p>
          </div>
        </section>

        <VoiceAssistantSection
          defaultLanguage={shop.language}
          onDataChanged={handleAssistantDataChanged}
        />

        {error && (
          <div role="alert" className="p-3 rounded-lg bg-red-50 text-red-700 text-xs font-semibold">
            {error}
          </div>
        )}

        {/* Staff & Permissions */}
        <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-blue-600" />
              <h2 className="text-sm font-bold">Shop Team &amp; Permissions ({members.length})</h2>
            </div>
            {canManageStaff && (
              <button
                type="button"
                onClick={() => setShowStaffForm((v) => !v)}
                className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{showStaffForm ? 'Close' : 'Add Staff'}</span>
              </button>
            )}
          </div>

          {showStaffForm && canManageStaff && (
            <form onSubmit={handleAddStaff} className="grid grid-cols-1 sm:grid-cols-5 gap-2 p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs">
              <input type="text" required placeholder="Name" value={sName} onChange={(e) => setSName(e.target.value)} className="rounded border border-slate-300 px-2.5 py-2" />
              <input type="tel" required placeholder="Mobile" value={sMobile} onChange={(e) => setSMobile(e.target.value)} className="rounded border border-slate-300 px-2.5 py-2" />
              <input type="email" required placeholder="Email" value={sEmail} onChange={(e) => setSEmail(e.target.value)} className="rounded border border-slate-300 px-2.5 py-2" />
              <input type="password" required minLength={8} placeholder="Password" value={sPass} onChange={(e) => setSPass(e.target.value)} className="rounded border border-slate-300 px-2.5 py-2" />
              <div className="flex gap-1.5">
                <select value={sRole} onChange={(e) => setSRole(e.target.value)} className="flex-1 rounded border border-slate-300 px-2 py-2">
                  {SHOP_ROLES.filter((r) => r !== 'OWNER').map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
                <button type="submit" disabled={busy} className="px-3 py-2 rounded bg-blue-600 text-white font-semibold">Save</button>
              </div>
            </form>
          )}

          <div className="divide-y divide-slate-200 text-xs">
            {members.map((m) => (
              <div key={m.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">{m.user.fullName} ({m.role})</p>
                  <p className="text-slate-500">{getRoleDescription(m.role)}</p>
                </div>
                <span className="text-slate-500">{m.user.email}</span>
              </div>
            ))}
          </div>
        </section>

        {/* Audit Trail */}
        <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-green-600" />
            <h2 className="text-sm font-bold">Security &amp; Audit Trail</h2>
          </div>
          {!hasPermission(role, 'AUDIT_READ') ? (
            <p className="text-xs text-slate-500">
              Audit logs are restricted to Owner, Manager, and Accountant roles.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 text-xs">
              {auditLogs.map((log) => (
                <div key={log.id} className="py-2 flex items-center justify-between gap-2">
                  <div>
                    <span className="font-mono font-semibold">{log.action}</span>
                    <span className="text-slate-500"> • {log.actorUser.fullName} ({log.entityType})</span>
                  </div>
                  <span className="text-slate-500">{new Date(log.createdAt).toLocaleString('en-IN')}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        <ProductCatalogueSection key={`products-${dataRefreshKey}`} shopId={shop.id} role={role} onAuditRefresh={() => loadState(true)} />

        <PartiesAndLedgerSection key={`parties-${dataRefreshKey}`} shopId={shop.id} role={role} onAuditRefresh={() => loadState(true)} />

        <PurchasesSection
          key={`purchases-${dataRefreshKey}`}
          shopId={shop.id}
          shopState={shop.state}
          role={role}
          onAuditRefresh={() => loadState(true)}
        />

        <SalesPosSection
          key={`sales-${dataRefreshKey}`}
          shopId={shop.id}
          shopState={shop.state}
          role={role}
          onAuditRefresh={() => loadState(true)}
        />

        <ExpensesSection key={`expenses-${dataRefreshKey}`} shopId={shop.id} role={role} onAuditRefresh={() => loadState(true)} />

        <PaymentsSection key={`payments-${dataRefreshKey}`} shopId={shop.id} role={role} onAuditRefresh={() => loadState(true)} />

        <ReportsSection key={`reports-${dataRefreshKey}`} shopId={shop.id} role={role} />

        <section className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900 flex items-center gap-2">
          <Sparkles className="w-4 h-4 shrink-0" />
          <span>Milestone 4 MVP complete (13-Agent Single-Model AI Voice Assistant with confirm-before-post drafts). WhatsApp &amp; UI redesign pending approval.</span>
        </section>
      </main>
    </div>
  );
}
