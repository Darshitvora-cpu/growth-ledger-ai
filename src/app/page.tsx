'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Bell,
  LayoutDashboard,
  LogOut,
  Menu,
  Mic,
  Moon,
  Package,
  Receipt,
  ShieldCheck,
  Store,
  Sun,
  UserPlus,
  Users,
} from 'lucide-react';
import { formatINR } from '@/lib/format';
import { getRoleDescription, hasPermission, SHOP_ROLES } from '@/lib/permissions';
import ProductCatalogueSection from '@/components/ProductCatalogueSection';
import PartiesAndLedgerSection from '@/components/PartiesAndLedgerSection';
import PurchasesSection from '@/components/PurchasesSection';
import SalesPosSection from '@/components/SalesPosSection';
import ExpensesSection from '@/components/ExpensesSection';
import PaymentsSection from '@/components/PaymentsSection';
import ReportsSection from '@/components/ReportsSection';
import VoiceAssistantSection from '@/components/VoiceAssistantSection';
import LandingPage from '@/components/LandingPage';
import PmsSection from '@/components/PmsSection';
import GrowthEngineSection from '@/components/GrowthEngineSection';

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
  const [activeTab, setActiveTab] = useState<'assistant' | 'dashboard' | 'pms' | 'growth' | 'transactions' | 'inventory' | 'notifications' | 'governance' | 'architecture' | 'more'>('assistant');
  const [dashPeriod, setDashPeriod] = useState<'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly'>('daily');
  const [txSubTab, setTxSubTab] = useState<'sales' | 'purchases' | 'expenses' | 'payments'>('sales');
  const [moreSubTab, setMoreSubTab] = useState<'reports' | 'parties' | 'team'>('reports');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [dashReport, setDashReport] = useState<{
    profitAndLoss?: { netSalesPaise?: string; grossProfitPaise?: string; netProfitPaise?: string; operatingExpensesPaise?: string };
    purchaseSummary?: { netPurchasesPaise?: string };
    balances?: { customerReceivablesSubledgerPaise?: string; supplierPayablesSubledgerPaise?: string };
    inventoryValuation?: { subledgerValuePaise?: string };
  } | null>(null);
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

  useEffect(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem('gl_theme') : null;
    if (saved === 'dark' || saved === 'light') {
      setTheme(saved);
      document.documentElement.classList.toggle('dark', saved === 'dark');
    }
  }, []);

  useEffect(() => {
    if (shop && hasPermission(role, 'REPORTS_PROFIT_READ')) {
      fetch(`/api/reports?period=${dashPeriod}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d) setDashReport(d);
        })
        .catch(() => {});
    }
  }, [activeTab, dashPeriod, shop, role, dataRefreshKey]);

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
    const authCard = (
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col gap-4 shadow-sm">
        <div className="flex items-center gap-2.5">
          <img src="/logo.png" alt="Growth Ledger AI" className="w-9 h-9 rounded-lg object-cover shadow-sm" />
          <div>
            <h2 className="text-lg font-bold">Growth Ledger AI</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">Secure Shop Account</p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg text-xs font-semibold">
          <button type="button" onClick={() => { setAuthTab('login'); setError(''); }} className={`py-2 rounded-md ${authTab === 'login' ? 'bg-white dark:bg-slate-900 shadow-sm text-blue-600' : 'text-slate-600 dark:text-slate-300'}`}>Sign In</button>
          <button type="button" onClick={() => { setAuthTab('register'); setError(''); }} className={`py-2 rounded-md ${authTab === 'register' ? 'bg-white dark:bg-slate-900 shadow-sm text-blue-600' : 'text-slate-600 dark:text-slate-300'}`}>Create Account</button>
        </div>
        {error && <div role="alert" className="p-2.5 rounded bg-red-50 text-red-700 text-xs font-semibold">{error}</div>}
        <form onSubmit={handleAuth} className="flex flex-col gap-3 text-xs">
          {authTab === 'register' && (
            <>
              <input type="text" required placeholder="Full Name" value={fullName} onChange={(e) => setFullName(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5" />
              <input type="tel" required placeholder="10-digit Mobile Number" value={mobile} onChange={(e) => setMobile(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5" />
            </>
          )}
          <input type="email" required placeholder="Email Address" value={email} onChange={(e) => setEmail(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5" />
          <input type="password" required minLength={authTab === 'register' ? 8 : 1} placeholder={authTab === 'register' ? 'Password (8+ characters)' : 'Password'} value={password} onChange={(e) => setPassword(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5" />
          <button type="submit" disabled={busy} className="py-2.5 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 disabled:opacity-50">{busy ? 'Please wait...' : authTab === 'login' ? 'Sign In' : 'Create Account'}</button>
        </form>
      </div>
    );
    return <LandingPage onSelectAuth={(tab) => { setAuthTab(tab); setError(''); }} authCard={authCard} />;
  }
  if (!shop) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
        <form
          onSubmit={handleCreateShop}
          className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col gap-4 shadow-sm text-xs"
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
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-3 py-2.5"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              placeholder="Category (e.g. Grocery & Kirana)"
              value={shopCategory}
              onChange={(e) => setShopCategory(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-3 py-2.5"
            />
            <input
              type="text"
              required
              placeholder="State (e.g. Maharashtra)"
              value={shopState}
              onChange={(e) => setShopState(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-3 py-2.5"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              value={costingMethod}
              onChange={(e) => setCostingMethod(e.target.value as 'FIFO' | 'WEIGHTED_AVERAGE')}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-3 py-2.5"
            >
              <option value="FIFO">Inventory Policy: FIFO</option>
              <option value="WEIGHTED_AVERAGE">Inventory Policy: Weighted Average</option>
            </select>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-3 py-2.5"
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
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-3 py-2.5 font-mono uppercase"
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
  const canViewReports = hasPermission(role, 'REPORTS_PROFIT_READ');

  function toggleTheme() {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('gl_theme', next);
      document.documentElement.classList.toggle('dark', next === 'dark');
    }
  }

  const navItems: Array<{
    id: 'assistant' | 'dashboard' | 'transactions' | 'inventory' | 'more';
    label: string;
    icon: React.ReactNode;
  }> = [
    { id: 'assistant', label: 'AI Assistant', icon: <Mic className="w-5 h-5" /> },
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-5 h-5" /> },
    { id: 'transactions', label: 'Transactions', icon: <Receipt className="w-5 h-5" /> },
    { id: 'inventory', label: 'Inventory', icon: <Package className="w-5 h-5" /> },
    { id: 'more', label: 'More', icon: <Menu className="w-5 h-5" /> },
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 dark:text-slate-100 pb-20 md:pb-0">
      <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 py-3 flex items-center justify-between sticky top-0 z-20">
        <div className="flex items-center gap-2.5">
          <img src="/logo.png" alt="Growth Ledger AI" className="w-9 h-9 rounded-lg object-cover shadow-sm" />
          <div>
            <p className="text-sm font-bold">{shop.name}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {user.fullName} • {role} • {shop.costingMethod}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <select
            aria-label="Voice & UI Language"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-semibold"
          >
            <option value="hi">HI</option>
            <option value="en">EN</option>
            <option value="gu">GU</option>
            <option value="mr">MR</option>
            <option value="ta">TA</option>
            <option value="te">TE</option>
            <option value="bn">BN</option>
          </select>
          <button
            type="button"
            aria-label="Toggle theme"
            onClick={toggleTheme}
            className="min-h-[40px] min-w-[40px] rounded-lg border border-slate-300 dark:border-slate-700 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={async () => {
              await fetch('/api/auth/logout', { method: 'POST' });
              await loadState();
            }}
            className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </div>
      </header>

      <div className="max-w-6xl mx-auto flex flex-col md:flex-row gap-4 p-4">
        {/* Desktop Sidebar — All 10 Primary Modules */}
        <aside className="hidden md:flex md:w-56 shrink-0 flex-col gap-1.5">
          {[
            { label: 'AI Assistant', icon: <Mic className="w-4 h-4" />, active: activeTab === 'assistant', onClick: () => setActiveTab('assistant') },
            { label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" />, active: activeTab === 'dashboard', onClick: () => setActiveTab('dashboard') },
            { label: 'Profit Management (PMS)', icon: <BarChart3 className="w-4 h-4" />, active: activeTab === 'pms', onClick: () => setActiveTab('pms') },
            { label: 'Sales Growth Engine', icon: <LayoutDashboard className="w-4 h-4" />, active: activeTab === 'growth', onClick: () => setActiveTab('growth') },
            { label: 'Sales & Billing', icon: <Receipt className="w-4 h-4" />, active: activeTab === 'transactions' && txSubTab === 'sales', onClick: () => { setActiveTab('transactions'); setTxSubTab('sales'); } },
            { label: 'Purchases', icon: <Package className="w-4 h-4" />, active: activeTab === 'transactions' && txSubTab === 'purchases', onClick: () => { setActiveTab('transactions'); setTxSubTab('purchases'); } },
            { label: 'Expenses', icon: <Receipt className="w-4 h-4" />, active: activeTab === 'transactions' && txSubTab === 'expenses', onClick: () => { setActiveTab('transactions'); setTxSubTab('expenses'); } },
            { label: 'Inventory', icon: <Package className="w-4 h-4" />, active: activeTab === 'inventory', onClick: () => setActiveTab('inventory') },
            { label: 'Customers & Suppliers', icon: <Users className="w-4 h-4" />, active: activeTab === 'more' && moreSubTab === 'parties', onClick: () => { setActiveTab('more'); setMoreSubTab('parties'); } },
            { label: 'Payments & Dues', icon: <Receipt className="w-4 h-4" />, active: activeTab === 'transactions' && txSubTab === 'payments', onClick: () => { setActiveTab('transactions'); setTxSubTab('payments'); } },
            { label: 'Reports & GST', icon: <BarChart3 className="w-4 h-4" />, active: activeTab === 'more' && moreSubTab === 'reports', onClick: () => { setActiveTab('more'); setMoreSubTab('reports'); } },
            { label: 'Notifications', icon: <Bell className="w-4 h-4" />, active: activeTab === 'notifications', onClick: () => setActiveTab('notifications') },
            { label: 'Agent & Cost Governance', icon: <ShieldCheck className="w-4 h-4" />, active: activeTab === 'governance', onClick: () => setActiveTab('governance') },
            { label: 'System Architecture', icon: <LayoutDashboard className="w-4 h-4" />, active: activeTab === 'architecture', onClick: () => setActiveTab('architecture') },
            { label: 'Settings & Team', icon: <ShieldCheck className="w-4 h-4" />, active: activeTab === 'more' && moreSubTab === 'team', onClick: () => { setActiveTab('more'); setMoreSubTab('team'); } },
          ].map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={item.onClick}
              className={`min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2.5 transition-colors ${
                item.active
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </aside>

        <main className="flex-1 min-w-0 flex flex-col gap-4">
          {error && (
            <div role="alert" className="p-3 rounded-lg bg-red-50 text-red-700 text-xs font-semibold">
              {error}
            </div>
          )}

          {activeTab === 'assistant' && (
            <VoiceAssistantSection
              defaultLanguage={language || shop.language}
              onDataChanged={handleAssistantDataChanged}
            />
          )}

          {activeTab === 'growth' && (
            <GrowthEngineSection
              key={`growth-${dataRefreshKey}`}
              shopId={shop.id}
              role={role}
              onOpenAssistant={() => setActiveTab('assistant')}
            />
          )}

          {activeTab === 'pms' && (
            <PmsSection
              key={`pms-${dataRefreshKey}`}
              shopId={shop.id}
              role={role}
              onDataChanged={handleAssistantDataChanged}
              onOpenAssistant={() => setActiveTab('assistant')}
            />
          )}

          {activeTab === 'dashboard' && (
            <section className="space-y-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-base font-bold">{shop.name} — Business Snapshot</h1>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Tap any card to open its detailed report or ledger.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'daily', label: 'Today' },
                      { id: 'weekly', label: 'Weekly' },
                      { id: 'monthly', label: 'Monthly' },
                      { id: 'quarterly', label: 'Quarterly' },
                      { id: 'yearly', label: 'Annually' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setDashPeriod(p.id)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border ${
                        dashPeriod === p.id
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('more');
                      setMoreSubTab('reports');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <BarChart3 className="w-4 h-4" />
                    Full Reports
                  </button>
                </div>
              </div>

              {!canViewReports ? (
                <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
                  Financial summary cards are restricted to Owner, Manager, and Accountant roles.
                </div>
              ) : (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {[
                    {
                      label: 'Today Sales',
                      value: formatINR(BigInt(dashReport?.profitAndLoss?.netSalesPaise ?? '0')),
                      onClick: () => {
                        setActiveTab('more');
                        setMoreSubTab('reports');
                      },
                    },
                    {
                      label: 'Today Purchases',
                      value: formatINR(BigInt(dashReport?.purchaseSummary?.netPurchasesPaise ?? '0')),
                      onClick: () => {
                        setActiveTab('more');
                        setMoreSubTab('reports');
                      },
                    },
                    {
                      label: 'Today Expenses',
                      value: formatINR(BigInt(dashReport?.profitAndLoss?.operatingExpensesPaise ?? '0')),
                      onClick: () => {
                        setActiveTab('more');
                        setMoreSubTab('reports');
                      },
                    },
                    {
                      label: 'Net Profit',
                      value: formatINR(BigInt(dashReport?.profitAndLoss?.netProfitPaise ?? '0')),
                      onClick: () => {
                        setActiveTab('more');
                        setMoreSubTab('reports');
                      },
                    },
                    {
                      label: 'Receivables',
                      value: formatINR(BigInt(dashReport?.balances?.customerReceivablesSubledgerPaise ?? '0')),
                      onClick: () => {
                        setActiveTab('more');
                        setMoreSubTab('parties');
                      },
                    },
                    {
                      label: 'Payables',
                      value: formatINR(BigInt(dashReport?.balances?.supplierPayablesSubledgerPaise ?? '0')),
                      onClick: () => {
                        setActiveTab('more');
                        setMoreSubTab('parties');
                      },
                    },
                    {
                      label: 'Stock Value',
                      value: formatINR(BigInt(dashReport?.inventoryValuation?.subledgerValuePaise ?? '0')),
                      onClick: () => setActiveTab('inventory'),
                    },
                    {
                      label: 'Gross Profit',
                      value: formatINR(BigInt(dashReport?.profitAndLoss?.grossProfitPaise ?? '0')),
                      onClick: () => {
                        setActiveTab('more');
                        setMoreSubTab('reports');
                      },
                    },
                  ].map((card) => (
                    <button
                      key={card.label}
                      type="button"
                      onClick={card.onClick}
                      className="min-h-[84px] text-left p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500 transition-colors flex flex-col justify-between"
                    >
                      <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                        {card.label}
                      </span>
                      <span className="text-base font-bold tabular-nums">{card.value}</span>
                    </button>
                  ))}
                </div>
              )}

              {canViewReports && dashReport && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold">Business Analysis</h2>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">Live Ledger &amp; Inventory Metrics</span>
                  </div>
                  {(() => {
                    const sales = Number(dashReport.profitAndLoss?.netSalesPaise ?? '0');
                    const gross = Number(dashReport.profitAndLoss?.grossProfitPaise ?? '0');
                    const net = Number(dashReport.profitAndLoss?.netProfitPaise ?? '0');
                    const exp = Number(dashReport.profitAndLoss?.operatingExpensesPaise ?? '0');
                    const rec = BigInt(dashReport.balances?.customerReceivablesSubledgerPaise ?? '0');
                    const pay = BigInt(dashReport.balances?.supplierPayablesSubledgerPaise ?? '0');
                    const stk = BigInt(dashReport.inventoryValuation?.subledgerValuePaise ?? '0');
                    const grossMargin = sales > 0 ? ((gross / sales) * 100).toFixed(1) : '0.0';
                    const netMargin = sales > 0 ? ((net / sales) * 100).toFixed(1) : '0.0';
                    const expRatio = sales > 0 ? ((exp / sales) * 100).toFixed(1) : '0.0';
                    const netWorking = rec + stk - pay;
                    return (
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                        <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                          <p className="text-slate-500 dark:text-slate-400">Gross Margin</p>
                          <p className="text-base font-bold tabular-nums">{grossMargin}%</p>
                        </div>
                        <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                          <p className="text-slate-500 dark:text-slate-400">Net Margin</p>
                          <p className="text-base font-bold tabular-nums">{netMargin}%</p>
                        </div>
                        <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                          <p className="text-slate-500 dark:text-slate-400">Expense Ratio</p>
                          <p className="text-base font-bold tabular-nums">{expRatio}%</p>
                        </div>
                        <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                          <p className="text-slate-500 dark:text-slate-400">Net Working Position</p>
                          <p className="text-base font-bold tabular-nums">{formatINR(netWorking)}</p>
                        </div>
                      </div>
                    );
                  })()}
                  {/* Animated Performance Bar Graph */}
                  {(() => {
                    const bars = [
                      { label: 'Sales', val: Math.max(0, Number(dashReport.profitAndLoss?.netSalesPaise ?? '0')), color: 'bg-blue-600' },
                      { label: 'Gross Profit', val: Math.max(0, Number(dashReport.profitAndLoss?.grossProfitPaise ?? '0')), color: 'bg-emerald-500' },
                      { label: 'Expenses', val: Math.max(0, Number(dashReport.profitAndLoss?.operatingExpensesPaise ?? '0')), color: 'bg-amber-500' },
                      { label: 'Net Profit', val: Math.max(0, Number(dashReport.profitAndLoss?.netProfitPaise ?? '0')), color: 'bg-indigo-500' },
                    ];
                    const maxVal = Math.max(1, ...bars.map((b) => b.val));
                    return (
                      <div className="pt-2 space-y-3">
                        <div className="flex items-center justify-between">
                          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            Power BI Style Financial Performance
                          </p>
                          <span className="text-[10px] font-mono text-slate-400">Live ₹ Breakdown</span>
                        </div>
                        <div className="space-y-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                          {bars.map((b) => {
                            const pct = Math.max(6, Math.round((b.val / maxVal) * 100));
                            return (
                              <div key={b.label} className="space-y-1">
                                <div className="flex items-center justify-between text-[11px]">
                                  <span className="font-semibold text-slate-700 dark:text-slate-200">{b.label}</span>
                                  <span className="font-mono font-bold tabular-nums">{formatINR(BigInt(b.val))}</span>
                                </div>
                                <div className="w-full h-2.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                                  <div
                                    className={`h-full ${b.color} rounded-full motion-safe:transition-all motion-safe:duration-700`}
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}
            </section>
          )}

          {activeTab === 'transactions' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 md:hidden">
                {[
                  { label: 'Sales & Billing', action: () => { setActiveTab('transactions'); setTxSubTab('sales'); } },
                  { label: 'Purchases', action: () => { setActiveTab('transactions'); setTxSubTab('purchases'); } },
                  { label: 'Expenses', action: () => { setActiveTab('transactions'); setTxSubTab('expenses'); } },
                  { label: 'Payments & Dues', action: () => { setActiveTab('transactions'); setTxSubTab('payments'); } },
                  { label: 'Customers & Suppliers', action: () => setMoreSubTab('parties') },
                  { label: 'Financial Reports', action: () => setMoreSubTab('reports') },
                  { label: 'Settings & Team', action: () => setMoreSubTab('team') },
                ].map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    onClick={q.action}
                    className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-left hover:border-blue-500"
                  >
                    {q.label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                {[
                  { id: 'sales', label: 'Sales / POS' },
                  { id: 'purchases', label: 'Purchases' },
                  { id: 'expenses', label: 'Expenses' },
                  { id: 'payments', label: 'Payments' },
                ].map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setTxSubTab(st.id as typeof txSubTab)}
                    className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-semibold ${
                      txSubTab === st.id
                        ? 'bg-blue-600 text-white'
                        : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
              {txSubTab === 'sales' && (
                <SalesPosSection
                  key={`sales-${dataRefreshKey}`}
                  shopId={shop.id}
                  shopState={shop.state}
                  role={role}
                  onAuditRefresh={handleAssistantDataChanged}
                />
              )}
              {txSubTab === 'purchases' && (
                <PurchasesSection
                  key={`purchases-${dataRefreshKey}`}
                  shopId={shop.id}
                  shopState={shop.state}
                  role={role}
                  onAuditRefresh={handleAssistantDataChanged}
                />
              )}
              {txSubTab === 'expenses' && (
                <ExpensesSection
                  key={`expenses-${dataRefreshKey}`}
                  shopId={shop.id}
                  role={role}
                  onAuditRefresh={handleAssistantDataChanged}
                />
              )}
              {txSubTab === 'payments' && (
                <PaymentsSection
                  key={`payments-${dataRefreshKey}`}
                  shopId={shop.id}
                  role={role}
                  onAuditRefresh={handleAssistantDataChanged}
                />
              )}
            </div>
          )}

          {activeTab === 'inventory' && (
            <ProductCatalogueSection
              key={`products-${dataRefreshKey}`}
              shopId={shop.id}
              role={role}
              onAuditRefresh={handleAssistantDataChanged}
            />
          )}

          {activeTab === 'architecture' && (
            <section className="space-y-4 text-xs">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <h2 className="text-sm font-bold">Growth Ledger AI — System Architecture Tree</h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  End-to-end multi-tenant SaaS topology, deterministic accounting core, and single-model AI orchestration.
                </p>
              </div>

              <div className="bg-slate-950 text-slate-100 border border-slate-800 rounded-xl p-4 font-mono text-[11px] overflow-x-auto leading-relaxed">
                <pre>{`Growth Ledger AI (Next.js 15 App Router + TypeScript)
├── 1. Presentation & Edge Layer (React 19 + Tailwind CSS)
│   ├── Public SaaS Landing (LandingPage.tsx) ──► Hero Robot, Watch Demo, Pricing, Auth
│   ├── Authenticated Shell (page.tsx) ──► 12-Module Sidebar + 5-Tab Mobile Bottom Nav
│   ├── Profit Management (PmsSection.tsx) ──► Staff Payroll, Advances, Budgets (80/90/100% Alerts)
│   ├── Sales Growth Engine (GrowthEngineSection.tsx) ──► Cross-Sell, Up-Sell, Reorder & Offers
│   ├── Voice & Multilingual UI (VoiceAssistantSection.tsx) ──► Web Speech API STT/TTS + Text Fallback
│   └── Hardware / Camera Bridge (BarcodeScannerModal.tsx) ──► BarcodeDetector API (EAN-13/8, UPC, Code-128)
│
├── 2. API Gateway, Auth & Multi-Tenant Security (src/app/api/*)
│   ├── Session Auth (src/lib/auth.ts) ──► jose HS256 JWT in HttpOnly SameSite=Lax Cookies
│   ├── Tenant Isolation ──► requireShopContext() enforces strict shopId row-level scoping
│   ├── Server-Side RBAC (src/lib/permissions.ts) ──► OWNER, MANAGER, ACCOUNTANT, CASHIER, INVENTORY_STAFF
│   └── Immutable Audit Trail (src/lib/audit.ts) ──► Transactional AuditLog writes on all mutations
│
├── 3. Deterministic Business & Accounting Core (src/lib/*)
│   ├── Exact Arithmetic (src/lib/format.ts) ──► BigInt paise (100 = ₹1) & milli-units (1000 = 1.000)
│   ├── 17-Account Double-Entry GL (accounting.ts) ──► Atomic $transaction; sum(debitPaise) === sum(creditPaise)
│   ├── Inventory Valuation Engine (inventory.ts) ──► Lot-tracked FIFO & Weighted Average (InventoryLot)
│   ├── GST Engine (gst.ts) ──► Intra-state CGST/SGST vs Inter-state IGST + ITC (1300) / Output (2100)
│   ├── PMS & Payroll Engine (services/pms.ts) ──► StaffEmployee, StaffPayment, ExpenseBudget
│   ├── Growth Intelligence (services/growth.ts) ──► Co-occurrence, Margin Up-Sell, Customer Segments
│   └── Domain Services (services/*) ──► Sales, Purchases, Expenses, Payments, Advance Allocation, Reports
│
├── 4. AI & Voice Orchestration Layer (src/lib/assistant/*)
│   ├── Ingress & Language Detection (languages.ts) ──► Unicode script + Romanized Hinglish/Gujlish routing
│   ├── Deterministic Intent Router (intent.ts) ──► Tier A zero-cost fast-path (BIZ-01..BIZ-13)
│   ├── Grounded Entity Resolution (service.ts) ──► Case-insensitive shopId-scoped SKU/Barcode/Party lookup
│   └── Human-in-the-Loop (HITL) Gate ──► Persists AssistantDraft (requiresConfirmation: true) before commit
│
└── 5. Persistence & Cloud Infrastructure
    ├── Prisma ORM (v6.x) ──► Dual-schema: SQLite (dev.db) + PostgreSQL (schema.postgresql.prisma)
    ├── Neon Serverless Postgres ──► Pooled (DATABASE_URL) + Direct unpooled (DATABASE_URL_UNPOOLED)
    └── Vercel Serverless Runtime ──► Preview & Production CI/CD via GitHub (vercel.json)`}</pre>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {[
                  {
                    title: '1. Presentation & Edge Layer',
                    body: 'Built on Next.js 15 App Router with React 19 client hydration and Tailwind CSS utility tokens. Uses Web Speech API (SpeechRecognition / speechSynthesis) with automatic text fallback, plus native BarcodeDetector camera streaming with manual entry fallback.',
                  },
                  {
                    title: '2. API Gateway & Multi-Tenant RBAC',
                    body: 'Stateless jose JWT authentication stored in HttpOnly cookies. Every Route Handler invokes requireShopContext() to bind queries to the authenticated shopId and enforce granular RBAC permissions before touching Prisma.',
                  },
                  {
                    title: '3. Deterministic Accounting & Inventory Core',
                    body: 'Zero floating-point currency math: all monetary values use BigInt paise and quantities use BigInt milli-units. Every financial mutation executes inside an atomic prisma.$transaction, posting balanced JournalEntry/JournalLine rows and updating InventoryLot/StockMovement records.',
                  },
                  {
                    title: '4. Single-Model AI & HITL Safety',
                    body: '13 logical business-agent profiles (BIZ-01 to BIZ-13) share one deterministic/single-model router. AI never computes totals or writes directly to the ledger; it generates an AssistantDraft requiring explicit user confirmation.',
                  },
                ].map((card) => (
                  <div key={card.title} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1.5">
                    <h3 className="font-bold text-blue-600 dark:text-blue-400">{card.title}</h3>
                    <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{card.body}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {activeTab === 'governance' && (
            <section className="space-y-4 text-xs">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold">Agent &amp; Cost Governance Dashboard</h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    13 In-App Business Agents • Single-Model Architecture • Per-JTBD Cost &amp; Audit Tracking
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-semibold">
                  Tier A Deterministic: ₹0.00 / op
                </span>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 overflow-x-auto">
                <h3 className="text-xs font-bold mb-2">JTBD Operations &amp; Cost Matrix</h3>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-2 pr-3 font-semibold">Agent</th>
                      <th className="py-2 pr-3 font-semibold">JTBD</th>
                      <th className="py-2 pr-3 font-semibold">Execution</th>
                      <th className="py-2 pr-3 font-semibold">Safety Gate</th>
                      <th className="py-2 font-semibold text-right">Cost / Op</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {[
                      ['BIZ-01', 'Intent Detection & Language Routing', 'Deterministic Fast-Path', 'Read-Only', '₹0.00'],
                      ['BIZ-02', 'Sales & POS Billing', 'Validated Prisma Tx', 'Confirm Required', '₹0.00'],
                      ['BIZ-03', 'Purchase & ITC Recording', 'Validated Prisma Tx', 'Confirm Required', '₹0.00'],
                      ['BIZ-04', 'Inventory & FIFO/WAvg Valuation', 'Deterministic Engine', 'Confirm Required', '₹0.00'],
                      ['BIZ-05', '17-Account Double-Entry GL', 'Balanced Journal Tx', 'Server-Enforced', '₹0.00'],
                      ['BIZ-06', 'P&L, GST & Custom Date Reports', 'Live SQL Aggregation', 'RBAC Gated', '₹0.00'],
                      ['BIZ-08', 'Expense Recording & Reversal', 'Validated Prisma Tx', 'Confirm Required', '₹0.00'],
                      ['BIZ-09', 'Customer & Supplier Khata', 'Party Ledger Service', 'RBAC Gated', '₹0.00'],
                      ['BIZ-10', 'Payments & Advance Allocation', 'Allocation Tx', 'Confirm Required', '₹0.00'],
                      ['BIZ-13', 'WhatsApp wa.me Sharing', 'User-Initiated Link', 'Preview Required', '₹0.00'],
                    ].map(([id, jtbd, mode, gate, cost]) => (
                      <tr key={id}>
                        <td className="py-2 pr-3 font-mono font-semibold text-blue-600 dark:text-blue-400">{id}</td>
                        <td className="py-2 pr-3 font-medium">{jtbd}</td>
                        <td className="py-2 pr-3 text-slate-600 dark:text-slate-300">{mode}</td>
                        <td className="py-2 pr-3 text-emerald-700 dark:text-emerald-400 font-semibold">{gate}</td>
                        <td className="py-2 text-right font-mono font-bold">{cost}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold">Core Inventory &amp; EOM Closure Reconciliation Bridge</h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Reads transaction-level Inventory, COGS &amp; Expense allocations for month-end ledger closure.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('more');
                      setMoreSubTab('reports');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-[11px] font-semibold hover:bg-blue-700"
                  >
                    Open EOM Reports →
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-[11px]">
                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <span className="text-slate-500 dark:text-slate-400 block">Core Inventory Sync</span>
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">Connected (Live Prisma)</span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <span className="text-slate-500 dark:text-slate-400 block">Expense &amp; Cost Allocation</span>
                    <span className="font-mono font-bold">
                      {formatINR(BigInt(dashReport?.profitAndLoss?.operatingExpensesPaise ?? '0'))}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <span className="text-slate-500 dark:text-slate-400 block">Stock Subledger Value</span>
                    <span className="font-mono font-bold">
                      {formatINR(BigInt(dashReport?.inventoryValuation?.subledgerValuePaise ?? '0'))}
                    </span>
                  </div>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
                <h3 className="text-xs font-bold">Recent Operation Audit Trail ({auditLogs.length})</h3>
                {auditLogs.length === 0 ? (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">No recent operations recorded yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {auditLogs.slice(0, 10).map((log) => (
                      <div key={log.id} className="py-1.5 flex items-center justify-between gap-2 text-[11px]">
                        <span>
                          <strong className="font-mono">{log.action}</strong> • {log.actorUser.fullName} ({log.entityType})
                        </span>
                        <span className="text-slate-500 dark:text-slate-400">{new Date(log.createdAt).toLocaleString('en-IN')}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}

          {activeTab === 'notifications' && (
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold">Notifications &amp; Business Alerts</h2>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">Live Shop Status</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setActiveTab('inventory')}
                  className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-left space-y-1 hover:border-amber-400"
                >
                  <p className="font-bold text-amber-900 dark:text-amber-200">Low Stock / Out of Stock / Expiry</p>
                  <p className="text-amber-800 dark:text-amber-300">
                    Review products needing reorder or approaching expiry in Inventory →
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => { setActiveTab('transactions'); setTxSubTab('payments'); }}
                  className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-left space-y-1 hover:border-blue-400"
                >
                  <p className="font-bold text-blue-900 dark:text-blue-200">Customer &amp; Supplier Payment Dues</p>
                  <p className="text-blue-800 dark:text-blue-300">
                    Receivables: {formatINR(BigInt(dashReport?.balances?.customerReceivablesSubledgerPaise ?? '0'))} • Payables: {formatINR(BigInt(dashReport?.balances?.supplierPayablesSubledgerPaise ?? '0'))} →
                  </p>
                </button>
              </div>
            </section>
          )}

          {activeTab === 'more' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 md:hidden">
                {[
                  { label: 'Sales & Billing', action: () => { setActiveTab('transactions'); setTxSubTab('sales'); } },
                  { label: 'Purchases', action: () => { setActiveTab('transactions'); setTxSubTab('purchases'); } },
                  { label: 'Expenses', action: () => { setActiveTab('transactions'); setTxSubTab('expenses'); } },
                  { label: 'Payments & Dues', action: () => { setActiveTab('transactions'); setTxSubTab('payments'); } },
                  { label: 'Customers & Suppliers', action: () => setMoreSubTab('parties') },
                  { label: 'Financial Reports', action: () => setMoreSubTab('reports') },
                  { label: 'Settings & Team', action: () => setMoreSubTab('team') },
                ].map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    onClick={q.action}
                    className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-left hover:border-blue-500"
                  >
                    {q.label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                {[
                  { id: 'reports', label: 'Financial Reports' },
                  { id: 'parties', label: 'Parties & Ledgers' },
                  { id: 'team', label: 'Team & Audit' },
                ].map((mt) => (
                  <button
                    key={mt.id}
                    type="button"
                    onClick={() => setMoreSubTab(mt.id as typeof moreSubTab)}
                    className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-semibold ${
                      moreSubTab === mt.id
                        ? 'bg-blue-600 text-white'
                        : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {mt.label}
                  </button>
                ))}
              </div>

              {moreSubTab === 'reports' && (
                <ReportsSection key={`reports-${dataRefreshKey}`} shopId={shop.id} role={role} />
              )}

              {moreSubTab === 'parties' && (
                <PartiesAndLedgerSection
                  key={`parties-${dataRefreshKey}`}
                  shopId={shop.id}
                  role={role}
                  onAuditRefresh={handleAssistantDataChanged}
                />
              )}

              {moreSubTab === 'team' && (
                <>
                  {/* Staff & Permissions */}
                  <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Users className="w-4 h-4 text-blue-600" />
                        <h2 className="text-sm font-bold">Shop Team &amp; Permissions ({members.length})</h2>
                      </div>
                      {canManageStaff && (
                        <button
                          type="button"
                          onClick={() => setShowStaffForm((v) => !v)}
                          className="min-h-[40px] px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>{showStaffForm ? 'Close' : 'Add Staff'}</span>
                        </button>
                      )}
                    </div>

                    {showStaffForm && canManageStaff && (
                      <form onSubmit={handleAddStaff} className="grid grid-cols-1 sm:grid-cols-5 gap-2 p-3 bg-slate-50 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 text-xs">
                        <input type="text" required placeholder="Name" value={sName} onChange={(e) => setSName(e.target.value)} className="rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-2" />
                        <input type="tel" required placeholder="Mobile" value={sMobile} onChange={(e) => setSMobile(e.target.value)} className="rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-2" />
                        <input type="email" required placeholder="Email" value={sEmail} onChange={(e) => setSEmail(e.target.value)} className="rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-2" />
                        <input type="password" required minLength={8} placeholder="Password" value={sPass} onChange={(e) => setSPass(e.target.value)} className="rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-2" />
                        <div className="flex gap-1.5">
                          <select value={sRole} onChange={(e) => setSRole(e.target.value)} className="flex-1 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-2">
                            {SHOP_ROLES.filter((r) => r !== 'OWNER').map((r) => (
                              <option key={r} value={r}>{r}</option>
                            ))}
                          </select>
                          <button type="submit" disabled={busy} className="px-3 py-2 rounded bg-blue-600 text-white font-semibold">Save</button>
                        </div>
                      </form>
                    )}

                    <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                      {members.map((m) => (
                        <div key={m.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="font-semibold">{m.user.fullName} ({m.role})</p>
                            <p className="text-slate-500 dark:text-slate-400">{getRoleDescription(m.role)}</p>
                          </div>
                          <span className="text-slate-500 dark:text-slate-400">{m.user.email}</span>
                        </div>
                      ))}
                    </div>
                  </section>

                  {/* Audit Trail */}
                  <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col gap-2">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-green-600" />
                      <h2 className="text-sm font-bold">Security &amp; Audit Trail</h2>
                    </div>
                    {!hasPermission(role, 'AUDIT_READ') ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Audit logs are restricted to Owner, Manager, and Accountant roles.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                        {auditLogs.map((log) => (
                          <div key={log.id} className="py-2 flex items-center justify-between gap-2">
                            <div>
                              <span className="font-mono font-semibold">{log.action}</span>
                              <span className="text-slate-500 dark:text-slate-400"> • {log.actorUser.fullName} ({log.entityType})</span>
                            </div>
                            <span className="text-slate-500 dark:text-slate-400">{new Date(log.createdAt).toLocaleString('en-IN')}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Mobile 5-Tab Bottom Navigation */}
      <nav
        aria-label="Primary mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 z-30"
      >
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveTab(item.id)}
            className={`min-h-[56px] py-1.5 px-1 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
              activeTab === item.id
                ? 'text-blue-600 dark:text-blue-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {item.icon}
            <span className="truncate max-w-full">{item.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
