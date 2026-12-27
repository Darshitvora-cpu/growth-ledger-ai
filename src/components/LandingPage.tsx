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
  Moon,
  Package,
  Receipt,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Sun,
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
  const [isDark, setIsDark] = useState(false);
  const [walkthroughStep, setWalkthroughStep] = useState(0);
  const [walkthroughPlaying, setWalkthroughPlaying] = useState(true);

  React.useEffect(() => {
    if (!walkthroughPlaying) return;
    const id = setInterval(() => {
      setWalkthroughStep((s) => (s + 1) % 4);
    }, 3200);
    return () => clearInterval(id);
  }, [walkthroughPlaying]);

  React.useEffect(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem('gl_theme') : null;
    const dark = saved === 'dark';
    setIsDark(dark);
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', dark);
    }
  }, []);

  function toggleLandingTheme() {
    const next = !isDark;
    setIsDark(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('gl_theme', next ? 'dark' : 'light');
      document.documentElement.classList.toggle('dark', next);
    }
  }

  return (
    <div className="min-h-screen bg-[#F4F6FA] dark:bg-[#111827] text-[#172033] dark:text-[#F8FAFC]">
      {/* A. Navigation Bar */}
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-slate-900/90 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between gap-4">
          <a href="#" className="flex items-center gap-2.5">
            <img src="/logo.png" alt="Growth Ledger AI" className="w-9 h-9 rounded-lg object-cover shadow-sm" />
            <span className="text-lg font-extrabold tracking-tight bg-gradient-to-r from-blue-600 via-emerald-500 to-indigo-600 bg-clip-text text-transparent">
              Growth Ledger AI
            </span>
          </a>
          <nav className="hidden md:flex items-center gap-5 text-xs font-semibold text-slate-600 dark:text-slate-300">
            <a href="#features" className="hover:text-[#2563EB]">Features</a>
            <a href="#how-it-works" className="hover:text-[#2563EB]">How It Works</a>
            <a href="#demo-preview" className="hover:text-[#2563EB]">Benefits</a>
            <a href="#watch-demo" className="hover:text-[#2563EB]">Watch Demo</a>
            <a href="#pricing" className="hover:text-[#2563EB]">Pricing</a>
            <a href="#faq" className="hover:text-[#2563EB]">FAQ</a>
          </nav>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Toggle theme"
              onClick={toggleLandingTheme}
              className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>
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
            Built for All Indian MSMEs: Pharmacy, Clothing, Utensils, Footwear, Kirana &amp; Retail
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

          {/* Animated Visual Showcase for Shopkeepers */}
          <div className="grid grid-cols-3 gap-3 p-4 rounded-2xl bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 text-white border border-slate-800 shadow-lg">
            <div className="p-3 rounded-xl bg-white/5 border border-white/10 flex flex-col items-center text-center gap-2">
              <div className="w-10 h-10 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center motion-safe:animate-pulse">
                <Mic className="w-5 h-5" />
              </div>
              <p className="text-[11px] font-bold">Speak in Any Language</p>
              <div className="flex items-end gap-1 h-4" aria-hidden="true">
                {[6, 12, 8, 14, 7].map((h, i) => (
                  <span key={i} className="w-1 rounded-full bg-emerald-400 motion-safe:animate-pulse" style={{ height: `${h}px`, animationDelay: `${i * 110}ms` }} />
                ))}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-white/5 border border-white/10 flex flex-col items-center text-center gap-2">
              <div className="w-10 h-10 rounded-full bg-blue-500/20 text-blue-400 flex items-center justify-center">
                <Barcode className="w-5 h-5 motion-safe:animate-bounce" />
              </div>
              <p className="text-[11px] font-bold">Scan Barcode</p>
              <span className="text-[10px] font-mono text-blue-300">EAN-13 • UPC • POS</span>
            </div>
            <div className="p-3 rounded-xl bg-white/5 border border-white/10 flex flex-col items-center text-center gap-2">
              <div className="w-10 h-10 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                <TrendingUp className="w-5 h-5" />
              </div>
              <p className="text-[11px] font-bold">Instant Profit &amp; Stock</p>
              <span className="text-[10px] font-mono text-emerald-300">40 left • ₹2,450</span>
            </div>
          </div>
        </div>

        <div id="auth-card" className="lg:col-span-5 flex justify-center">
          {authCard}
        </div>
      </section>

      {/* C. Built for Growing Businesses (Khatabook-style Illustrated Cards) */}
      <section className="bg-white dark:bg-slate-900 border-y border-slate-200 dark:border-slate-800 py-12">
        <div className="max-w-6xl mx-auto px-4 space-y-8">
          <div className="text-center max-w-2xl mx-auto space-y-1">
            <p className="text-xs font-bold uppercase tracking-wider text-[#2563EB] dark:text-blue-400">
              Powerful Features To Help You
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold">Built with features for growing businesses</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
            <div className="p-6 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <h3 className="text-lg font-bold">Business management on the go</h3>
                <p className="text-slate-600 dark:text-slate-300">Use Growth Ledger AI across desktop and mobile devices.</p>
                <ul className="space-y-1.5 pt-1 text-slate-700 dark:text-slate-200">
                  <li className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> Real-time stock &amp; ledger sync across devices</li>
                  <li className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> Role-based access for Owner, Manager &amp; Cashier</li>
                </ul>
              </div>
              <svg viewBox="0 0 280 110" className="w-full h-28" fill="none" aria-hidden="true">
                <circle cx="52" cy="48" r="16" fill="#FDBA74" />
                <path d="M36 44 C36 30, 68 30, 68 44" fill="#1E293B" />
                <path d="M26 105 C26 78, 78 78, 78 105" fill="#2563EB" />
                <circle cx="115" cy="36" r="16" fill="#DBEAFE" stroke="#2563EB" strokeWidth="2" className="motion-safe:animate-pulse" />
                <line x1="115" y1="36" x2="115" y2="27" stroke="#2563EB" strokeWidth="2" strokeLinecap="round" />
                <line x1="115" y1="36" x2="122" y2="36" stroke="#2563EB" strokeWidth="2" strokeLinecap="round" />
                <rect x="155" y="26" width="95" height="72" rx="10" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="2" />
                <rect x="168" y="42" width="52" height="8" rx="4" fill="#2563EB" />
                <rect x="168" y="58" width="68" height="6" rx="3" fill="#CBD5E1" />
                <rect x="168" y="72" width="46" height="6" rx="3" fill="#10B981" />
                <circle cx="245" cy="30" r="11" fill="#16A34A" />
                <path d="M240 30 L244 34 L250 27" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>

            <div className="p-6 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <h3 className="text-lg font-bold">One app for all your business needs</h3>
                <p className="text-slate-600 dark:text-slate-300">Smart features for Pharmacy, Clothing, Kirana &amp; Retail.</p>
                <ul className="space-y-1.5 pt-1 text-slate-700 dark:text-slate-200">
                  <li className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> One place for all credit/debit &amp; GST entries</li>
                  <li className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> Faster collection with one-tap WhatsApp reminders</li>
                </ul>
              </div>
              <svg viewBox="0 0 280 110" className="w-full h-28" fill="none" aria-hidden="true">
                <circle cx="52" cy="48" r="16" fill="#FDBA74" />
                <path d="M36 44 C36 30, 68 30, 68 44" fill="#0F172A" />
                <path d="M26 105 C26 78, 78 78, 78 105" fill="#10B981" />
                <rect x="108" y="28" width="76" height="70" rx="10" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="2" />
                <text x="146" y="58" textAnchor="middle" fill="#16A34A" fontSize="16" fontWeight="bold">₹5,000</text>
                <text x="146" y="76" textAnchor="middle" fill="#64748B" fontSize="9">Khata Settled</text>
                <circle cx="222" cy="54" r="22" fill="#DCFCE7" stroke="#16A34A" strokeWidth="2" className="motion-safe:animate-pulse" />
                <path d="M214 54 L220 60 L232 48" stroke="#16A34A" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
          </div>
        </div>
      </section>

      {/* D. 3 Things That Run Automatically (Visual Illustrated Cards) */}
      <section id="features" className="max-w-6xl mx-auto px-4 py-12 space-y-6">
        <div className="text-center max-w-2xl mx-auto space-y-1">
          <h2 className="text-2xl sm:text-3xl font-bold">3 Things That Run Automatically</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            No typing bills. No complex spreadsheets.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 text-xs">
          {/* Card 1: AI Voice Ledger */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm flex flex-col">
            <div className="h-44 bg-gradient-to-br from-blue-50 to-indigo-50 dark:from-slate-800 dark:to-slate-900 flex items-center justify-center p-4">
              <svg viewBox="0 0 220 120" className="w-full h-full max-w-[220px]" fill="none" aria-hidden="true">
                <rect x="20" y="18" width="46" height="84" rx="10" fill="#FFFFFF" stroke="#2563EB" strokeWidth="2.5" />
                <circle cx="43" cy="54" r="10" fill="#DBEAFE" />
                <rect x="40" y="47" width="6" height="11" rx="3" fill="#2563EB" />
                <g className="motion-safe:animate-pulse">
                  <line x1="78" y1="58" x2="78" y2="62" stroke="#2563EB" strokeWidth="3" strokeLinecap="round" />
                  <line x1="86" y1="46" x2="86" y2="74" stroke="#10B981" strokeWidth="3" strokeLinecap="round" />
                  <line x1="94" y1="36" x2="94" y2="84" stroke="#2563EB" strokeWidth="3" strokeLinecap="round" />
                  <line x1="102" y1="48" x2="102" y2="72" stroke="#10B981" strokeWidth="3" strokeLinecap="round" />
                  <line x1="110" y1="55" x2="110" y2="65" stroke="#2563EB" strokeWidth="3" strokeLinecap="round" />
                </g>
                <rect x="124" y="20" width="76" height="80" rx="10" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="2" />
                <circle cx="138" cy="38" r="5" fill="#16A34A" />
                <rect x="148" y="35" width="40" height="6" rx="3" fill="#CBD5E1" />
                <circle cx="138" cy="60" r="5" fill="#16A34A" />
                <rect x="148" y="57" width="34" height="6" rx="3" fill="#CBD5E1" />
                <circle cx="138" cy="82" r="5" fill="#16A34A" />
                <rect x="148" y="79" width="42" height="6" rx="3" fill="#CBD5E1" />
              </svg>
            </div>
            <div className="p-4 space-y-2 flex-1 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <p className="font-bold text-sm">AI Voice Ledger</p>
                  <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">Voice</span>
                </div>
                <p className="text-slate-600 dark:text-slate-400 mt-1">Speak sales, udhaar &amp; payouts in your language.</p>
              </div>
              <a href="#auth-card" onClick={() => onSelectAuth('register')} className="inline-flex items-center gap-1 font-semibold text-[#2563EB] hover:underline pt-1">
                Try Voice →
              </a>
            </div>
          </div>

          {/* Card 2: Live Profit & Loss */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm flex flex-col">
            <div className="h-44 bg-gradient-to-br from-emerald-50 to-blue-50 dark:from-slate-800 dark:to-slate-900 flex items-center justify-center p-4">
              <svg viewBox="0 0 220 120" className="w-full h-full max-w-[220px]" fill="none" aria-hidden="true">
                <rect x="18" y="22" width="110" height="76" rx="10" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="2" />
                <rect x="30" y="64" width="12" height="22" rx="3" fill="#93C5FD" />
                <rect x="48" y="52" width="12" height="34" rx="3" fill="#3B82F6" />
                <rect x="66" y="42" width="12" height="44" rx="3" fill="#2563EB" />
                <rect x="84" y="34" width="12" height="52" rx="3" fill="#10B981" className="motion-safe:animate-pulse" />
                <rect x="102" y="46" width="12" height="40" rx="3" fill="#16A34A" />
                <circle cx="170" cy="46" r="22" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="2" />
                <circle cx="170" cy="46" r="13" stroke="#2563EB" strokeWidth="6" strokeDasharray="55 30" />
                <rect x="142" y="76" width="56" height="24" rx="6" fill="#DCFCE7" stroke="#16A34A" strokeWidth="1.5" />
                <text x="170" y="92" textAnchor="middle" fill="#15803D" fontSize="10" fontWeight="bold">₹18,450 ↑</text>
              </svg>
            </div>
            <div className="p-4 space-y-2 flex-1 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <p className="font-bold text-sm">Live Profit &amp; Loss</p>
                  <span className="text-[11px] font-mono font-semibold text-emerald-600 dark:text-emerald-400">₹18,450 ↑</span>
                </div>
                <p className="text-slate-600 dark:text-slate-400 mt-1">See today&apos;s net profit &amp; expenses instantly.</p>
              </div>
              <a href="#demo-preview" className="inline-flex items-center gap-1 font-semibold text-[#2563EB] hover:underline pt-1">
                View Profit →
              </a>
            </div>
          </div>

          {/* Card 3: Smart Stock Alerts */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm flex flex-col">
            <div className="h-44 bg-gradient-to-br from-amber-50 to-emerald-50 dark:from-slate-800 dark:to-slate-900 flex items-center justify-center p-4">
              <svg viewBox="0 0 220 120" className="w-full h-full max-w-[220px]" fill="none" aria-hidden="true">
                <rect x="22" y="24" width="76" height="72" rx="10" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="2" />
                <rect x="34" y="38" width="22" height="18" rx="4" fill="#3B82F6" />
                <rect x="62" y="38" width="22" height="18" rx="4" fill="#2563EB" />
                <rect x="34" y="62" width="22" height="18" rx="4" fill="#60A5FA" />
                <rect x="62" y="62" width="22" height="18" rx="4" fill="#10B981" />
                <circle cx="96" cy="30" r="10" fill="#16A34A" />
                <path d="M92 30 L95 33 L101 27" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                <rect x="122" y="34" width="76" height="62" rx="10" fill="#FFFFFF" stroke="#F59E0B" strokeWidth="2" />
                <circle cx="160" cy="54" r="11" fill="#FEF3C7" className="motion-safe:animate-pulse" />
                <text x="160" y="58" textAnchor="middle" fill="#D97706" fontSize="13" fontWeight="bold">!</text>
                <text x="160" y="82" textAnchor="middle" fill="#92400E" fontSize="9" fontWeight="bold">Low Stock Alert</text>
              </svg>
            </div>
            <div className="p-4 space-y-2 flex-1 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <p className="font-bold text-sm">Smart Stock Alerts</p>
                  <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">Low Stock</span>
                </div>
                <p className="text-slate-600 dark:text-slate-400 mt-1">Auto-deducts sold items &amp; warns before stock ends.</p>
              </div>
              <a href="#auth-card" onClick={() => onSelectAuth('register')} className="inline-flex items-center gap-1 font-semibold text-[#2563EB] hover:underline pt-1">
                Check Stock →
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* E. How It Works */}
      <section id="how-it-works" className="bg-white dark:bg-slate-900 border-y border-slate-200 dark:border-slate-800 py-12">
        <div className="max-w-6xl mx-auto px-4 space-y-6">
          <h2 className="text-2xl font-bold">How It Works</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            {STEPS.map((s, idx) => (
              <div key={s.step} className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-2 hover:border-blue-500 transition-colors">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold text-[#2563EB] dark:text-blue-400">STEP {s.step}</span>
                  <span className="w-7 h-7 rounded-lg bg-blue-100 dark:bg-blue-950 text-blue-600 dark:text-blue-400 flex items-center justify-center motion-safe:animate-pulse">
                    {idx === 0 && <Mic className="w-4 h-4" />}
                    {idx === 1 && <Sparkles className="w-4 h-4" />}
                    {idx === 2 && <CheckCircle2 className="w-4 h-4" />}
                    {idx === 3 && <TrendingUp className="w-4 h-4" />}
                  </span>
                </div>
                <p className="font-bold text-sm">{s.title}</p>
                <p className="text-slate-600 dark:text-slate-400">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Interactive Product Preview */}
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

      {/* Watch Demo — Auto-Playing Shopkeeper Walkthrough + Desktop/Mobile Mockup */}
      <section id="watch-demo" className="max-w-6xl mx-auto px-4 pb-12">
        <div className="rounded-2xl bg-slate-900 text-white border border-slate-800 p-6 space-y-5 shadow-lg">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-5 flex items-center gap-4">
              <svg viewBox="0 0 120 130" className="w-24 h-28 shrink-0" fill="none" aria-hidden="true">
                <circle cx="52" cy="46" r="18" fill="#FDBA74" />
                <path d="M32 40 C32 22, 72 22, 72 40 Z" fill="#DC2626" />
                <path d="M44 52 Q52 58 60 52" stroke="#1E293B" strokeWidth="2" strokeLinecap="round" />
                <path d="M24 126 C24 88, 80 88, 80 126" fill="#2563EB" />
                <path d="M76 92 L106 72" stroke="#FDBA74" strokeWidth="7" strokeLinecap="round" />
              </svg>
              <div className="space-y-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                  Desktop + Mobile Sync
                </span>
                <h3 className="text-lg font-bold leading-snug">
                  Business hua aur bhi easy with Growth Ledger AI
                </h3>
                <p className="text-xs text-slate-400">
                  Manage Digital Khata, GST Billing &amp; Stock from your phone or counter PC.
                </p>
              </div>
            </div>
            <div className="lg:col-span-7 grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5">
                <p className="text-[10px] font-mono text-blue-400">DESKTOP DASHBOARD</p>
                <p className="font-bold">You&apos;ll Get: ₹13,480</p>
                <p className="text-slate-400">You&apos;ll Give: ₹2,340 • Stock: ₹94,200</p>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5">
                <p className="text-[10px] font-mono text-emerald-400">MOBILE KHATA</p>
                <p className="font-bold">Ramesh • ₹3,000 Due</p>
                <p className="text-slate-400">Tap WhatsApp → Remind in 1 click</p>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                Interactive Shopkeeper Walkthrough
              </span>
              <h3 className="text-lg font-bold">Watch How Growth Ledger AI Works in 12 Seconds</h3>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => setWalkthroughPlaying((p) => !p)}
                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 font-semibold"
              >
                {walkthroughPlaying ? 'Pause' : 'Play'}
              </button>
              <button
                type="button"
                onClick={() => setWalkthroughStep((s) => (s + 1) % 4)}
                className="px-3 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 font-semibold"
              >
                Next Step →
              </button>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2 text-[11px] font-semibold">
            {['1. Speak or Scan', '2. Confirm Draft', '3. Stock & Invoice', '4. Profit & WhatsApp'].map((label, i) => (
              <button
                key={label}
                type="button"
                onClick={() => { setWalkthroughStep(i); setWalkthroughPlaying(false); }}
                className={`p-2 rounded-lg text-left border transition-colors ${
                  walkthroughStep === i
                    ? 'bg-blue-600/20 border-blue-500 text-white'
                    : 'bg-slate-800/60 border-slate-800 text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="p-5 rounded-xl bg-slate-950 border border-slate-800 min-h-[110px] flex flex-col justify-center gap-2 text-xs">
            {walkthroughStep === 0 && (
              <>
                <p className="text-emerald-400 font-semibold">Step 1: Shopkeeper speaks or scans barcode</p>
                <p className="text-base font-bold">&ldquo;Aaj 10 packet Maggi bechi cash mein.&rdquo;</p>
                <p className="text-slate-400">Works in Hindi, Gujarati, English &amp; Hinglish — or tap Scan for EAN-13/UPC.</p>
              </>
            )}
            {walkthroughStep === 1 && (
              <>
                <p className="text-blue-400 font-semibold">Step 2: AI prepares a verified draft (zero guesswork)</p>
                <p className="text-base font-bold">Sale Draft: 10 pcs Maggi • ₹140.00 • Cash (1001)</p>
                <p className="text-slate-400">Shopkeeper reviews quantity &amp; price and taps Confirm &amp; Post.</p>
              </>
            )}
            {walkthroughStep === 2 && (
              <>
                <p className="text-emerald-400 font-semibold">Step 3: Inventory &amp; Double-Entry Ledger update atomically</p>
                <p className="text-base font-bold">Stock: 50 → 40 pcs • Invoice INV-00012 Generated</p>
                <p className="text-slate-400">Dr Cash ₹140.00 / Cr Sales &amp; Output GST ₹140.00 (Balanced).</p>
              </>
            )}
            {walkthroughStep === 3 && (
              <>
                <p className="text-emerald-400 font-semibold">Step 4: Live Profit &amp; One-Tap WhatsApp Invoice</p>
                <p className="text-base font-bold">Dashboard Net Profit Updated • Ready to Share on WhatsApp</p>
                <p className="text-slate-400">Print / PDF invoice or send a wa.me bill summary to the customer.</p>
              </>
            )}
          </div>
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
