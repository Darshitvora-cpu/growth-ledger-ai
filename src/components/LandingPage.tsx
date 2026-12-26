'use client';

import React, { useState } from 'react';
import {
  BarChart3,
  Barcode,
  BookOpen,
  CheckCircle2,
  Globe,
  MessageCircle,
  Mic,
  Package,
  Receipt,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  TrendingUp,
} from 'lucide-react';

interface LandingPageProps {
  onSelectAuth: (tab: 'login' | 'register') => void;
  authCard: React.ReactNode;
}

const PROBLEMS = [
  'Manual bookkeeping in paper bahi-khata',
  'Incorrect stock calculations & shrinkage',
  'Difficulty tracking daily gross & net profit',
  'Pending customer payments & forgotten reminders',
  'Complicated ERP / accounting software',
  'Time-consuming billing and manual entries',
];

const FEATURES = [
  { icon: Mic, title: 'AI Voice Assistant', desc: 'Speak in Hindi, Gujarati, or English to record sales, purchases, and expenses.' },
  { icon: Barcode, title: 'Mobile Barcode Scanner', desc: 'Scan EAN-13, EAN-8, UPC, and Code 128 barcodes with your phone camera.' },
  { icon: Receipt, title: 'Smart Billing & POS', desc: 'Fast GST-compliant billing with cash, UPI, card, and credit support.' },
  { icon: Package, title: 'Inventory Management', desc: 'Real-time stock tracking with FIFO & Weighted Average valuation.' },
  { icon: TrendingUp, title: 'Profit & Loss', desc: 'Instant daily, monthly, and custom-date Gross & Net Profit reports.' },
  { icon: BookOpen, title: 'Customer & Supplier Ledgers', desc: 'Searchable Khata ledgers, advance allocation, and safe reversals.' },
  { icon: ShoppingBag, title: 'Purchase & Expense Tracking', desc: 'Record supplier bills, Input GST, and operating expenses effortlessly.' },
  { icon: MessageCircle, title: 'WhatsApp Sharing', desc: 'One-tap user-initiated wa.me invoice and payment reminder previews.' },
  { icon: ShieldCheck, title: 'GST Accounting', desc: '17-account double-entry GL with CGST, SGST, IGST, and Trial Balance.' },
  { icon: Globe, title: 'Multilingual Support', desc: 'Built for Indian shopkeepers in Hindi, Gujarati, English, and more.' },
];

const STEPS = [
  { step: '01', title: 'Speak, Type, or Scan', desc: 'Say "Aaj 10 packet Maggi bechi" or scan a product barcode.' },
  { step: '02', title: 'AI Understands Request', desc: 'Our 13-agent single-model router extracts items, quantities, and party.' },
  { step: '03', title: 'Shopkeeper Confirms', desc: 'Review the draft preview and tap Confirm — nothing posts without approval.' },
  { step: '04', title: 'Everything Updates', desc: 'Inventory, double-entry ledger, Khata, and P&L reports update atomically.' },
];

const FAQS = [
  { q: 'How does voice entry work?', a: 'Tap the mic, speak naturally in Hindi, Gujarati, or English, review the preview card, and confirm.' },
  { q: 'Which languages are supported?', a: 'Hindi, Gujarati, English, and Hinglish are prioritized, with extensible Indian language support.' },
  { q: 'Does barcode scanning work on mobile?', a: 'Yes, Android Chrome/Edge supports live camera scanning; all browsers include manual barcode fallback.' },
  { q: 'Is my shop data private?', a: 'Every shop is strictly tenant-isolated with server-side role-based access control and audit logs.' },
];

export default function LandingPage({ onSelectAuth, authCard }: LandingPageProps) {
  const [demoTab, setDemoTab] = useState<'sale' | 'expense' | 'profit'>('sale');

  return (
    <div className="min-h-screen bg-[#F4F6FA] dark:bg-[#111827] text-[#172033] dark:text-[#F8FAFC]">
      {/* A. Navigation Bar */}
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-slate-900/90 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between gap-4">
          <a href="#" className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#2563EB] text-white flex items-center justify-center shadow-sm">
              <Store className="w-5 h-5" />
            </div>
            <span className="text-base font-bold tracking-tight">Growth Ledger AI</span>
          </a>
          <nav className="hidden md:flex items-center gap-5 text-xs font-semibold text-slate-600 dark:text-slate-300">
            <a href="#features" className="hover:text-[#2563EB]">Features</a>
            <a href="#how-it-works" className="hover:text-[#2563EB]">How It Works</a>
            <a href="#demo-preview" className="hover:text-[#2563EB]">Benefits</a>
            <a href="#pricing" className="hover:text-[#2563EB]">Pricing</a>
            <a href="#faq" className="hover:text-[#2563EB]">FAQ</a>
          </nav>
          <div className="flex items-center gap-2">
            <a
              href="#auth-card"
              onClick={() => onSelectAuth('login')}
              className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Login
            </a>
            <a
              href="#auth-card"
              onClick={() => onSelectAuth('register')}
              className="px-3.5 py-2 rounded-lg bg-[#2563EB] text-white text-xs font-semibold hover:bg-blue-700"
            >
              Get Started
            </a>
          </div>
        </div>
      </header>

      {/* B. Hero + Auth Card */}
      <section className="max-w-6xl mx-auto px-4 py-10 lg:py-14 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        <div className="lg:col-span-7 space-y-5">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold border border-emerald-200 dark:border-emerald-800">
            <Sparkles className="w-3.5 h-3.5" />
            Built for Indian MSMEs &amp; Kirana Stores
          </span>
          <h1 className="text-3xl sm:text-5xl font-bold tracking-tight leading-tight">
            Just Speak. Your Business Get Managed.
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 max-w-2xl">
            Manage sales, purchases, inventory, expenses and accounting with an AI-powered business assistant designed for Indian shopkeepers.
          </p>
          <div className="flex flex-wrap gap-3">
            <a
              href="#auth-card"
              onClick={() => onSelectAuth('register')}
              className="px-5 py-2.5 rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-blue-700 shadow-sm"
            >
              Get Started
            </a>
            <a
              href="#demo-preview"
              className="px-5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Explore Demo
            </a>
          </div>

          {/* Voice Assistant Preview Strip */}
          <div className="p-4 rounded-2xl bg-slate-900 text-slate-100 border border-slate-800 space-y-2.5 text-xs">
            <div className="flex items-center justify-between text-slate-400">
              <span className="inline-flex items-center gap-2 font-semibold text-emerald-400">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="motion-safe:animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
                </span>
                <Mic className="w-3.5 h-3.5" /> AI Voice Assistant (Demo Preview)
              </span>
              <div className="flex items-center gap-1" aria-hidden="true">
                {[3, 6, 4, 7, 5].map((h, i) => (
                  <span
                    key={i}
                    className="w-0.5 rounded-full bg-emerald-400/80 motion-safe:animate-pulse"
                    style={{ height: `${h * 2}px`, animationDelay: `${i * 120}ms` }}
                  />
                ))}
                <span className="font-mono ml-2">23+ Languages</span>
              </div>
            </div>
            <p className="font-medium text-white">&ldquo;Aaj 10 packet Maggi bechi cash mein.&rdquo;</p>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-300">
              <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700">1. Speak</span>
              <span>→</span>
              <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700">2. AI Draft: 10 pcs Maggi ₹140</span>
              <span>→</span>
              <span className="px-2 py-0.5 rounded bg-emerald-900/60 border border-emerald-700 text-emerald-300 font-semibold">3. Confirm &amp; Post</span>
              <span>→</span>
              <span className="px-2 py-0.5 rounded bg-blue-900/60 border border-blue-700 text-blue-300">4. Stock &amp; P&amp;L Updated</span>
            </div>
          </div>
        </div>

        <div id="auth-card" className="lg:col-span-5 flex justify-center">
          {authCard}
        </div>
      </section>

      {/* C. Problem Section */}
      <section className="bg-white dark:bg-slate-900 border-y border-slate-200 dark:border-slate-800 py-12">
        <div className="max-w-6xl mx-auto px-4 space-y-6">
          <div className="max-w-2xl">
            <h2 className="text-2xl font-bold">Why Traditional Accounting Fails Shopkeepers</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Busy retail counters don&apos;t have time for complex ERP screens.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            {PROBLEMS.map((p) => (
              <div key={p} className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-medium">
                {p}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* D. Product Solution (10 Feature Cards) */}
      <section id="features" className="max-w-6xl mx-auto px-4 py-12 space-y-6">
        <div className="max-w-2xl">
          <h2 className="text-2xl font-bold">Everything Your Shop Needs in One Place</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Voice-first workflows backed by a deterministic 17-account double-entry ledger.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          {FEATURES.map((f) => {
            const Icon = f.icon;
            return (
              <div key={f.title} className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950 text-[#2563EB] dark:text-blue-400 flex items-center justify-center">
                  <Icon className="w-4 h-4" />
                </div>
                <p className="font-bold">{f.title}</p>
                <p className="text-slate-600 dark:text-slate-400 leading-relaxed">{f.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* E. How It Works */}
      <section id="how-it-works" className="bg-white dark:bg-slate-900 border-y border-slate-200 dark:border-slate-800 py-12">
        <div className="max-w-6xl mx-auto px-4 space-y-6">
          <h2 className="text-2xl font-bold">How It Works</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            {STEPS.map((s) => (
              <div key={s.step} className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-1.5">
                <span className="font-mono text-xs font-bold text-[#2563EB] dark:text-blue-400">STEP {s.step}</span>
                <p className="font-bold text-sm">{s.title}</p>
                <p className="text-slate-600 dark:text-slate-400">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* F. Interactive Product Preview */}
      <section id="demo-preview" className="max-w-6xl mx-auto px-4 py-12 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-2xl font-bold">Interactive Product Preview (Demo Data)</h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">Sample figures from Shree Ganesh Kirana (Demo).</p>
          </div>
          <div className="flex gap-2 text-xs font-semibold">
            {(['sale', 'expense', 'profit'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setDemoTab(t)}
                className={`px-3 py-1.5 rounded-lg border capitalize ${
                  demoTab === t
                    ? 'bg-[#2563EB] text-white border-[#2563EB]'
                    : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs space-y-2">
          {demoTab === 'sale' && (
            <>
              <p className="font-bold text-sm">Sample Voice Sale — INV-DEMO-001</p>
              <p className="text-slate-600 dark:text-slate-300">2 pcs Basmati Rice 1kg @ ₹110.00 (incl. 5% GST) • Cash</p>
              <p className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">Total: ₹220.00 • Stock Updated: 20 → 18 pcs • Journal Balanced</p>
            </>
          )}
          {demoTab === 'expense' && (
            <>
              <p className="font-bold text-sm">Sample Voice Expense — EXP-DEMO-001</p>
              <p className="text-slate-600 dark:text-slate-300">&ldquo;Aaj ₹250 electricity bill pay kiya&rdquo; • Cash (1001)</p>
              <p className="font-mono font-semibold text-amber-700 dark:text-amber-400">Dr Operating Expense (6001) ₹250.00 / Cr Cash (1001) ₹250.00</p>
            </>
          )}
          {demoTab === 'profit' && (
            <>
              <p className="font-bold text-sm flex items-center gap-1.5"><BarChart3 className="w-4 h-4 text-[#2563EB]" /> Sample Daily P&amp;L Snapshot</p>
              <p className="font-mono">Net Sales: ₹1,047.62 • COGS: ₹750.00 • Gross Profit: ₹297.62 • Expenses: ₹250.00 • Net Profit: ₹47.62</p>
            </>
          )}
        </div>
      </section>

      {/* G. Pricing Section */}
      <section id="pricing" className="bg-white dark:bg-slate-900 border-y border-slate-200 dark:border-slate-800 py-12">
        <div className="max-w-3xl mx-auto px-4 text-center space-y-4">
          <h2 className="text-2xl font-bold">Simple, Transparent Pricing</h2>
          <div className="p-6 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#2563EB] dark:text-blue-400">MSME Starter Plan</p>
            <p className="text-4xl font-bold font-mono">₹399<span className="text-sm font-normal text-slate-500">/month</span></p>
            <ul className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5">
              <li className="flex items-center justify-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> AI Voice &amp; Text Assistant (HI / GU / EN)</li>
              <li className="flex items-center justify-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> 17-Account Double-Entry GL, GST &amp; FIFO Inventory</li>
              <li className="flex items-center justify-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Mobile Barcode POS &amp; WhatsApp Sharing</li>
            </ul>
            <a
              href="#auth-card"
              onClick={() => onSelectAuth('register')}
              className="inline-block mt-2 px-5 py-2.5 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-blue-700"
            >
              Start Free Pilot
            </a>
          </div>
        </div>
      </section>

      {/* H. FAQ Section */}
      <section id="faq" className="max-w-4xl mx-auto px-4 py-12 space-y-4">
        <h2 className="text-2xl font-bold">Frequently Asked Questions</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          {FAQS.map((item) => (
            <div key={item.q} className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
              <p className="font-bold">{item.q}</p>
              <p className="text-slate-600 dark:text-slate-400">{item.a}</p>
            </div>
          ))}
        </div>
      </section>

      {/* I. Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 py-6 text-xs text-slate-500 dark:text-slate-400">
        <div className="max-w-6xl mx-auto px-4 flex flex-wrap items-center justify-between gap-3">
          <span className="font-semibold text-slate-700 dark:text-slate-200">Growth Ledger AI</span>
          <div className="flex flex-wrap gap-4">
            <a href="#features" className="hover:underline">Product</a>
            <a href="#features" className="hover:underline">Features</a>
            <a href="#faq" className="hover:underline">Help</a>
            <a href="#pricing" className="hover:underline">Pricing</a>
            <a href="#auth-card" onClick={() => onSelectAuth('login')} className="hover:underline">Login</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
