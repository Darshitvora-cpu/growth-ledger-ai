'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Sparkles, TrendingUp, Users } from 'lucide-react';
import { formatINR } from '@/lib/format';
import { hasPermission } from '@/lib/permissions';

interface GrowthOverviewDto {
  kpis: {
    acceptedCount: number;
    dismissedCount: number;
    conversionPct: number;
    incrementalRevenuePaise: string;
    incrementalProfitPaise: string;
    activeRulesCount: number;
    activeOffersCount: number;
  };
  offers: Array<{
    id: string;
    title: string;
    offerType: string;
    discountPct: number;
    minMarginPct: number;
    endDate: string | null;
  }>;
  customerInsights: Array<{
    id: string;
    name: string;
    mobile: string | null;
    orderCount: number;
    lifetimeRevenuePaise: string;
    lastPurchaseDate: string | null;
    daysSinceLast: number | null;
    segment: string;
  }>;
}

type GrowthSubTab =
  | 'dashboard'
  | 'cross_sell'
  | 'up_sell'
  | 'fbt'
  | 'patterns'
  | 'repeat'
  | 'offers'
  | 'campaigns'
  | 'analytics'
  | 'advisor'
  | 'settings';

export default function GrowthEngineSection({
  shopId,
  role,
  onOpenAssistant,
}: {
  shopId: string;
  role: string;
  onOpenAssistant?: () => void;
}) {
  const canView = hasPermission(role, 'REPORTS_PROFIT_READ');
  const canWrite = hasPermission(role, 'AI_SALE_CONFIRM');

  const [subTab, setSubTab] = useState<GrowthSubTab>('dashboard');
  const [overview, setOverview] = useState<GrowthOverviewDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [offerTitle, setOfferTitle] = useState('');
  const [offerType, setOfferType] = useState('BUNDLE');
  const [offerDiscount, setOfferDiscount] = useState('5');

  const loadGrowth = useCallback(async () => {
    if (!canView) return;
    try {
      const res = await fetch('/api/growth/overview', { cache: 'no-store' });
      if (res.ok) setOverview(await res.json());
    } catch {
      // ignore transient errors
    }
  }, [canView]);

  useEffect(() => {
    loadGrowth();
  }, [shopId, loadGrowth]);

  if (!canView) {
    return (
      <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-500">
        Sales Growth Engine is restricted to Owner, Manager, and Accountant roles.
      </div>
    );
  }

  async function handleCreateOffer(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/growth/offers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: offerTitle,
          offerType,
          discountPct: Number(offerDiscount),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to create offer');
        return;
      }
      setNotice(`Created offer "${offerTitle}".`);
      setOfferTitle('');
      await loadGrowth();
    } finally {
      setBusy(false);
    }
  }

  const subTabs: Array<{ id: GrowthSubTab; label: string }> = [
    { id: 'dashboard', label: 'Growth Dashboard' },
    { id: 'cross_sell', label: 'Cross-Sell' },
    { id: 'up_sell', label: 'Up-Sell' },
    { id: 'fbt', label: 'Frequently Bought Together' },
    { id: 'patterns', label: 'Customer Patterns' },
    { id: 'repeat', label: 'Repeat Purchases' },
    { id: 'offers', label: 'Offers & Promotions' },
    { id: 'campaigns', label: 'Campaigns' },
    { id: 'analytics', label: 'Growth Analytics' },
    { id: 'advisor', label: 'AI Sales Advisor' },
    { id: 'settings', label: 'Settings' },
  ];

  return (
    <section className="space-y-4 text-xs">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-blue-600" />
            <h2 className="text-sm font-bold">Sales Growth Engine</h2>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Cross-Sell • Up-Sell • Repeat Intelligence
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {subTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-2.5 py-1.5 rounded-lg font-semibold border ${
                subTab === t.id
                  ? 'bg-blue-600 text-white border-blue-600'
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

      {(subTab === 'dashboard' || subTab === 'analytics') && overview && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: 'Attributable Revenue', val: formatINR(BigInt(overview.kpis.incrementalRevenuePaise)) },
            { label: 'Incremental Gross Profit', val: formatINR(BigInt(overview.kpis.incrementalProfitPaise)) },
            { label: 'Accepted / Dismissed', val: `${overview.kpis.acceptedCount} / ${overview.kpis.dismissedCount}` },
            { label: 'Conversion Rate', val: `${overview.kpis.conversionPct}%` },
          ].map((c) => (
            <div key={c.label} className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <p className="text-slate-500 dark:text-slate-400">{c.label}</p>
              <p className="text-base font-bold font-mono tabular-nums mt-1">{c.val}</p>
            </div>
          ))}
        </div>
      )}

      {(subTab === 'cross_sell' || subTab === 'up_sell' || subTab === 'fbt') && (
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
          <h3 className="font-bold flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-emerald-600" /> Live POS Recommendation Engine
          </h3>
          <p className="text-slate-600 dark:text-slate-300">
            Active rules: <strong>{overview?.kpis.activeRulesCount ?? 0}</strong>. When you add items in <strong>Sales &amp; Billing</strong>, complementary Cross-Sell and higher-margin Up-Sell suggestions appear automatically with stock and margin checks.
          </p>
        </div>
      )}

      {(subTab === 'patterns' || subTab === 'repeat') && overview && (
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto space-y-2">
          <h3 className="font-bold flex items-center gap-1.5">
            <Users className="w-4 h-4 text-blue-600" /> Customer Purchase Patterns &amp; Reorder Estimates
          </h3>
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-1.5 pr-3">Customer</th>
                <th className="py-1.5 pr-3">Segment</th>
                <th className="py-1.5 pr-3 text-right">Orders</th>
                <th className="py-1.5 pr-3 text-right">Lifetime Revenue</th>
                <th className="py-1.5 text-right">Last Purchase</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {overview.customerInsights.map((c) => (
                <tr key={c.id}>
                  <td className="py-1.5 pr-3 font-semibold">{c.name}</td>
                  <td className="py-1.5 pr-3 font-mono text-[11px]">{c.segment}</td>
                  <td className="py-1.5 pr-3 text-right">{c.orderCount}</td>
                  <td className="py-1.5 pr-3 text-right font-mono">{formatINR(BigInt(c.lifetimeRevenuePaise))}</td>
                  <td className="py-1.5 text-right font-mono">{c.lastPurchaseDate ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {(subTab === 'offers' || subTab === 'campaigns') && (
        <div className="space-y-4">
          {canWrite && (
            <form onSubmit={handleCreateOffer} className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap gap-2 items-end">
              <input required placeholder="Offer Title (e.g. Maggi + Sauce Bundle)" value={offerTitle} onChange={(e) => setOfferTitle(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded px-2.5 py-1.5 bg-white dark:bg-slate-800" />
              <select value={offerType} onChange={(e) => setOfferType(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded px-2.5 py-1.5 bg-white dark:bg-slate-800">
                <option value="BUNDLE">BUNDLE</option>
                <option value="BUY_X_GET_Y">BUY_X_GET_Y</option>
                <option value="QUANTITY_DISCOUNT">QUANTITY_DISCOUNT</option>
                <option value="CATEGORY">CATEGORY</option>
                <option value="LOYALTY">LOYALTY</option>
              </select>
              <input required type="number" min={0} max={50} placeholder="Discount %" value={offerDiscount} onChange={(e) => setOfferDiscount(e.target.value)} className="w-24 border border-slate-300 dark:border-slate-700 rounded px-2.5 py-1.5 bg-white dark:bg-slate-800" />
              <button type="submit" disabled={busy} className="px-3 py-1.5 rounded bg-blue-600 text-white font-semibold">Save Offer</button>
            </form>
          )}
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
            <h3 className="font-bold">Active Offers &amp; Campaigns ({overview?.offers.length ?? 0})</h3>
            {(overview?.offers ?? []).map((o) => (
              <div key={o.id} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex justify-between">
                <span className="font-semibold">{o.title} ({o.offerType})</span>
                <span className="font-mono">{o.discountPct}% off • Min Margin {o.minMarginPct}%</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'advisor' && (
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
          <h3 className="font-bold">AI Sales Advisor</h3>
          <p className="text-slate-600 dark:text-slate-300">
            Ask Growth Ledger AI about top cross-selling products, customer reorder opportunities, or today&apos;s sales growth.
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
          <h3 className="font-bold">Sales Growth Engine Settings</h3>
          <p className="text-slate-600 dark:text-slate-300">
            Only active, in-stock products are recommended. Offers enforce a 0–50% discount cap and never auto-modify invoice prices without shopkeeper confirmation.
          </p>
        </div>
      )}
    </section>
  );
}
