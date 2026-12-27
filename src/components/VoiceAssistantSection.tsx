'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Barcode,
  Bot,
  CheckCircle2,
  Mic,
  MicOff,
  Send,
  ShieldCheck,
  Volume2,
  XCircle,
} from 'lucide-react';
import { VOICE_LANGUAGES } from '@/lib/assistant/languages';
import BarcodeScannerModal from '@/components/BarcodeScannerModal';

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  }
}

interface Turn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  agentBadge?: string;
  groundedFacts?: Array<{ label: string; value: string }>;
  draft?: { id: string; actionKind: string; summary: string; expiresAt: string } | null;
  draftState?: 'PENDING' | 'CONFIRMED' | 'CANCELLED';
}

const SAMPLE_PROMPTS = [
  'Aaj 10 packet Maggi bechi',
  'Ramesh se 20 box purchase kiye',
  'Aaj ₹500 electricity bill pay kiya',
  'Amit se ₹2,000 payment receive hua',
  'Maggi ka kitna stock bacha hai?',
  'Mera aaj ka gross profit aur net profit kitna hai?',
  'Kaunse products out of stock hain?',
];

export default function VoiceAssistantSection({
  defaultLanguage,
  onDataChanged,
}: {
  defaultLanguage: string;
  onDataChanged?: () => void;
}) {
  const initialLang =
    defaultLanguage === 'gu' || defaultLanguage === 'en' ? defaultLanguage : 'hi';
  const [lang, setLang] = useState<'hi' | 'gu' | 'en'>(initialLang);
  const [input, setInput] = useState('');
  const [inputMode, setInputMode] = useState<'TEXT' | 'VOICE'>('TEXT');
  const [listening, setListening] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const [busy, setBusy] = useState(false);
  const [voiceNote, setVoiceNote] = useState('');
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const [turns, setTurns] = useState<Turn[]>([
    {
      id: 'welcome',
      role: 'assistant',
      agentBadge: 'BIZ-01 • Single-Model Router',
      text: 'Namaste! Speak or type in Hindi/Hinglish, Gujarati/Gujlish, or English. Every number comes from your real books, and nothing posts until you confirm.',
    },
  ]);

  const activeLangMeta = VOICE_LANGUAGES.find((l) => l.code === lang) ?? VOICE_LANGUAGES[0];

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {}
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  function findBestVoice(bcp47: string): SpeechSynthesisVoice | null {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices();
    if (!voices.length) return null;
    const target = bcp47.toLowerCase();
    const prefix = target.split('-')[0];
    return (
      voices.find((v) => v.lang.toLowerCase() === target) ??
      voices.find((v) => v.lang.toLowerCase().startsWith(`${prefix}-`) || v.lang.toLowerCase() === prefix) ??
      null
    );
  }

  function speakText(text: string, bcp47: string) {
    if (!speakReplies) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setVoiceNote('Spoken replies (TTS) are not supported in this browser. Text reply is shown above.');
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const voices = window.speechSynthesis.getVoices();
      const matchedVoice = findBestVoice(bcp47);
      if (voices.length > 0 && !matchedVoice) {
        setVoiceNote(
          `No spoken voice for ${bcp47} is installed in this browser. Showing text reply instead.`
        );
        return;
      }
      const u = new SpeechSynthesisUtterance(text);
      u.lang = matchedVoice?.lang || bcp47;
      if (matchedVoice) u.voice = matchedVoice;
      u.onerror = () => {
        setVoiceNote('Could not play spoken reply. Check device audio; text reply is shown above.');
      };
      window.speechSynthesis.speak(u);
    } catch {
      setVoiceNote('Could not play spoken reply. Text reply is shown above.');
    }
  }

  function getSpeechErrorMessage(errorCode?: string): string {
    switch (errorCode) {
      case 'not-allowed':
      case 'service-not-allowed':
        return 'Microphone permission denied. Allow mic access in browser settings or type your command below.';
      case 'no-speech':
        return 'No speech detected. Tap Speak and try again, or type below.';
      case 'audio-capture':
        return 'No working microphone found. Check mic connection or type below.';
      case 'network':
        return 'Speech recognition network error. Check internet or type your command below.';
      case 'aborted':
        return 'Voice capture stopped.';
      default:
        return 'Could not capture audio. Check microphone permissions or type below.';
    }
  }

  async function sendQuery(rawText: string, modeOverride?: 'TEXT' | 'VOICE') {
    const message = rawText.trim();
    if (!message || busy) return;
    setInput('');
    setVoiceNote('');
    setBusy(true);
    setTurns((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text: message }]);

    try {
      const res = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message,
          language: lang,
          inputMode: modeOverride ?? inputMode,
        }),
      });
      const data = await res.json().catch(() => ({}));
      const replyText = data.answer || data.error || 'Could not process command.';
      setTurns((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          agentBadge: data.agentId ? `${data.agentId} • ${data.agentName}` : undefined,
          text: replyText,
          groundedFacts: data.groundedFacts ?? [],
          draft: data.requiresConfirmation && data.draft ? data.draft : null,
          draftState: data.requiresConfirmation && data.draft ? 'PENDING' : undefined,
        },
      ]);
      speakText(data.spokenSummary || replyText, data.bcp47 || activeLangMeta.bcp47);
    } catch {
      setInput(message);
      setTurns((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          text: 'Network error: could not reach the server. Your command is restored below — please retry.',
        },
      ]);
    } finally {
      setBusy(false);
      setInputMode('TEXT');
    }
  }

  async function handleConfirm(turnId: string, draftId: string) {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/assistant/drafts/${draftId}/confirm`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setTurns((prev) =>
          prev.map((t) => (t.id === turnId ? { ...t, draftState: 'CONFIRMED' } : t))
        );
        const msg = `Confirmed & Posted: ${data.message}`;
        setTurns((prev) => [
          ...prev,
          { id: `c-${Date.now()}`, role: 'assistant', agentBadge: 'Committed', text: msg },
        ]);
        speakText(data.message, activeLangMeta.bcp47);
        onDataChanged?.();
      } else {
        setTurns((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: 'assistant',
            text: `Could not post: ${data.error || 'Unknown error.'}`,
          },
        ]);
      }
    } catch {
      setTurns((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: 'Network error while confirming. Draft remains pending — please check your records before retrying.',
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel(turnId: string, draftId: string) {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/assistant/drafts/${draftId}/cancel`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setTurns((prev) =>
          prev.map((t) => (t.id === turnId ? { ...t, draftState: 'CANCELLED' } : t))
        );
        setTurns((prev) => [
          ...prev,
          { id: `x-${Date.now()}`, role: 'assistant', text: 'Draft cancelled. Nothing was posted.' },
        ]);
      } else {
        setTurns((prev) => [
          ...prev,
          {
            id: `xe-${Date.now()}`,
            role: 'assistant',
            text: `Could not cancel draft: ${data.error || 'Unknown error.'}`,
          },
        ]);
      }
    } catch {
      setTurns((prev) => [
        ...prev,
        {
          id: `xe-${Date.now()}`,
          role: 'assistant',
          text: 'Network error while cancelling draft. Please retry.',
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  function handleLanguageChange(nextLang: 'hi' | 'gu' | 'en') {
    if (listening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {}
      setListening(false);
    }
    setLang(nextLang);
    setVoiceNote('');
  }

  function toggleVoice() {
    setVoiceNote('');
    if (listening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {}
      setListening(false);
      return;
    }
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      setVoiceNote(
        'Browser Speech-to-Text is unavailable here (supported in Chrome/Edge). Please type your command below.'
      );
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.lang = activeLangMeta.bcp47;
      rec.interimResults = false;
      rec.onresult = (e) => {
        const transcript = e.results?.[0]?.[0]?.transcript ?? '';
        if (transcript) {
          // Edit-before-send safety: populate input so shopkeeper can verify numbers/names!
          setInput(transcript);
          setInputMode('VOICE');
          setVoiceNote('Transcript captured. Review the text below and tap Send.');
        } else {
          setVoiceNote('No speech captured. Tap Speak to try again, or type below.');
        }
      };
      rec.onerror = (e) => {
        setListening(false);
        setVoiceNote(getSpeechErrorMessage(e?.error));
      };
      rec.onend = () => {
        recognitionRef.current = null;
        setListening(false);
      };
      recognitionRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      recognitionRef.current = null;
      setListening(false);
      setVoiceNote('Could not start microphone. Check mic permissions in browser settings or type below.');
    }
  }

  return (
    <section className="bg-white dark:bg-slate-900 border border-blue-200 rounded-xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div
            className={`relative w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 to-emerald-500 text-white flex items-center justify-center shadow-sm ${
              listening ? 'ring-4 ring-emerald-400/50 motion-safe:animate-pulse' : ''
            }`}
            aria-hidden="true"
          >
            <svg viewBox="0 0 32 32" className="w-7 h-7" fill="none">
              <rect x="6" y="7" width="20" height="18" rx="6" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.8" />
              <circle cx="12" cy="14" r="1.8" fill="currentColor" className={busy ? 'motion-safe:animate-ping' : ''} />
              <circle cx="20" cy="14" r="1.8" fill="currentColor" className={busy ? 'motion-safe:animate-ping' : ''} />
              <path
                d={listening ? 'M11 20 Q16 23 21 20' : 'M12 20 Q16 22 20 20'}
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
              <line x1="16" y1="3" x2="16" y2="7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              <circle cx="16" cy="2.5" r="1.3" fill="#34D399" />
            </svg>
          </div>
          <div>
            <h2 className="text-sm font-bold">Growth Ledger AI Voice Assistant</h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              13 business-agent roles • 1 shared model • Live verified books
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            aria-label="Assistant Language"
            value={lang}
            onChange={(e) => handleLanguageChange(e.target.value as 'hi' | 'gu' | 'en')}
            className="border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 bg-white dark:bg-slate-900"
          >
            <option value="hi">Hindi / Hinglish</option>
            <option value="gu">Gujarati / Gujlish</option>
            <option value="en">English</option>
          </select>
          <label className="inline-flex items-center gap-1 cursor-pointer text-[11px] font-medium text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={speakReplies}
              onChange={(e) => setSpeakReplies(e.target.checked)}
            />
            <Volume2 className="w-3.5 h-3.5" />
            <span>Speak</span>
          </label>
        </div>
      </div>

      <div className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
        <ShieldCheck className="w-3.5 h-3.5 text-green-600 shrink-0" />
        <span>Zero AI arithmetic • Explicit confirmation required before posting</span>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {SAMPLE_PROMPTS.map((p) => (
          <button
            key={p}
            type="button"
            disabled={busy}
            onClick={() => sendQuery(p, 'TEXT')}
            className="px-2.5 py-1 rounded-full border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-[11px] font-medium hover:border-blue-400 hover:bg-blue-50 disabled:opacity-50"
          >
            {p}
          </button>
        ))}
      </div>

      {/* Conversation feed */}
      <div className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-col gap-2.5 max-h-[360px] overflow-y-auto">
        {turns.map((turn) => (
          <div
            key={turn.id}
            className={`p-2.5 rounded-lg text-xs flex flex-col gap-1.5 ${
              turn.role === 'user'
                ? 'self-end max-w-[85%] bg-blue-600 text-white'
                : 'self-start max-w-[92%] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100'
            }`}
          >
            {turn.agentBadge && (
              <span className="text-[10px] font-mono font-semibold text-blue-700">
                {turn.agentBadge}
              </span>
            )}
            <p>{turn.text}</p>

            {turn.groundedFacts && turn.groundedFacts.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 pt-1">
                {turn.groundedFacts.map((f) => (
                  <div key={f.label} className="p-1.5 rounded bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800">
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">{f.label}</p>
                    <p className="font-bold tabular-nums">{f.value}</p>
                  </div>
                ))}
              </div>
            )}

            {turn.draft && (
              <div className="mt-1 p-2.5 rounded-lg border border-amber-300 bg-amber-50 flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-amber-950">{turn.draft.summary}</span>
                {turn.draftState === 'CONFIRMED' ? (
                  <span className="px-2.5 py-1 rounded bg-green-600 text-white font-semibold inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Posted
                  </span>
                ) : turn.draftState === 'CANCELLED' ? (
                  <span className="px-2.5 py-1 rounded bg-slate-300 text-slate-800 font-semibold inline-flex items-center gap-1">
                    <XCircle className="w-3.5 h-3.5" />
                    Cancelled
                  </span>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleCancel(turn.id, turn.draft!.id)}
                      className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold text-slate-700 dark:text-slate-200"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleConfirm(turn.id, turn.draft!.id)}
                      className="px-3 py-1.5 rounded bg-green-600 text-white font-semibold hover:bg-green-700 disabled:opacity-60"
                    >
                      Confirm &amp; Post
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      {voiceNote && <p className="text-[11px] text-amber-800">{voiceNote}</p>}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendQuery(input);
        }}
        className="flex gap-2"
      >
        <button
          type="button"
          onClick={toggleVoice}
          aria-label={listening ? 'Stop listening' : 'Tap Avatar to Speak'}
          aria-pressed={listening}
          title={listening ? 'Listening... tap to stop' : 'Tap Avatar to Speak'}
          className={`px-2.5 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 min-h-[44px] transition-all ${
            listening
              ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 ring-2 ring-emerald-400/50'
              : 'border-blue-200 dark:border-slate-700 bg-gradient-to-r from-blue-600 to-emerald-500 text-white hover:opacity-95 shadow-sm'
          }`}
        >
          <svg viewBox="0 0 32 32" className="w-7 h-7 shrink-0" fill="none" aria-hidden="true">
            <rect x="6" y="7" width="20" height="18" rx="6" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.8" />
            <circle cx="12" cy="14" r="1.9" fill="currentColor" className="motion-safe:animate-pulse" />
            <circle cx="20" cy="14" r="1.9" fill="currentColor" className="motion-safe:animate-pulse" />
            <path
              d={listening ? 'M10 20 Q16 24 22 20' : 'M12 20 Q16 22 20 20'}
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
            <line x1="16" y1="3" x2="16" y2="7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            <circle cx="16" cy="2.5" r="1.3" fill={listening ? '#34D399' : '#FDE047'} />
          </svg>
          <span className="hidden sm:inline">{listening ? 'Listening...' : 'Tap to Speak'}</span>
        </button>
        <button
          type="button"
          onClick={() => setScannerOpen(true)}
          aria-label="Scan Barcode"
          title="Scan Barcode"
          className="px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-blue-400 inline-flex items-center gap-1.5 min-h-[44px] text-xs font-semibold"
        >
          <Barcode className="w-4 h-4" />
          <span className="hidden sm:inline">Scan</span>
        </button>
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Speak or type a command (e.g. Aaj 10 packet Maggi bechi)..."
          className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs min-h-[44px]"
        />
        <button
          type="submit"
          disabled={busy || !input.trim()}
          className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 min-h-[44px] disabled:opacity-50"
        >
          <Send className="w-3.5 h-3.5" />
          <span>Send</span>
        </button>
      </form>
      <BarcodeScannerModal
        open={scannerOpen}
        title="Scan Barcode in AI Assistant"
        onClose={() => setScannerOpen(false)}
        onDetected={(code) => {
          void fetch(`/api/products/barcode/${encodeURIComponent(code)}`)
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => {
              if (d?.product?.name) {
                setInput(`Sell 1 ${d.product.name}`);
              } else {
                setInput(code);
              }
            });
        }}
      />
    </section>
  );
}
