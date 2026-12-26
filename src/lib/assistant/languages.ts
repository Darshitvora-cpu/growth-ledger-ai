export interface VoiceLanguageOption {
  code: string;
  name: string;
  nativeName: string;
  bcp47: string;
  rtl?: boolean;
  voiceUiReady: boolean;
}

/**
 * Extensible registry covering English + all 22 Eighth Schedule Indian languages.
 * Initially active in the Voice Assistant UI: Hindi (hi), Gujarati (gu), English (en).
 */
export const VOICE_LANGUAGES: readonly VoiceLanguageOption[] = [
  { code: 'hi', name: 'Hindi / Hinglish', nativeName: 'हिन्दी', bcp47: 'hi-IN', voiceUiReady: true },
  { code: 'gu', name: 'Gujarati / Gujlish', nativeName: 'ગુજરાતી', bcp47: 'gu-IN', voiceUiReady: true },
  { code: 'en', name: 'English', nativeName: 'English', bcp47: 'en-IN', voiceUiReady: true },
  { code: 'mr', name: 'Marathi', nativeName: 'मराठी', bcp47: 'mr-IN', voiceUiReady: false },
  { code: 'bn', name: 'Bengali', nativeName: 'বাংলা', bcp47: 'bn-IN', voiceUiReady: false },
  { code: 'ta', name: 'Tamil', nativeName: 'தமிழ்', bcp47: 'ta-IN', voiceUiReady: false },
  { code: 'te', name: 'Telugu', nativeName: 'తెలుగు', bcp47: 'te-IN', voiceUiReady: false },
  { code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ', bcp47: 'kn-IN', voiceUiReady: false },
  { code: 'ml', name: 'Malayalam', nativeName: 'മലയാളം', bcp47: 'ml-IN', voiceUiReady: false },
  { code: 'pa', name: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ', bcp47: 'pa-IN', voiceUiReady: false },
  { code: 'ur', name: 'Urdu', nativeName: 'اردو', bcp47: 'ur-IN', rtl: true, voiceUiReady: false },
  { code: 'or', name: 'Odia', nativeName: 'ଓଡ଼ିଆ', bcp47: 'or-IN', voiceUiReady: false },
  { code: 'as', name: 'Assamese', nativeName: 'অসমীয়া', bcp47: 'as-IN', voiceUiReady: false },
  { code: 'mai', name: 'Maithili', nativeName: 'मैथिली', bcp47: 'mai-IN', voiceUiReady: false },
  { code: 'sat', name: 'Santali', nativeName: 'ᱥᱟᱱᱛᱟᱲᱤ', bcp47: 'sat-IN', voiceUiReady: false },
  { code: 'ks', name: 'Kashmiri', nativeName: 'कॉशुर / كٲشُر', bcp47: 'ks-IN', rtl: true, voiceUiReady: false },
  { code: 'ne', name: 'Nepali', nativeName: 'नेपाली', bcp47: 'ne-IN', voiceUiReady: false },
  { code: 'kok', name: 'Konkani', nativeName: 'कोंकणी', bcp47: 'kok-IN', voiceUiReady: false },
  { code: 'sd', name: 'Sindhi', nativeName: 'سنڌي / सिन्धी', bcp47: 'sd-IN', rtl: true, voiceUiReady: false },
  { code: 'doi', name: 'Dogri', nativeName: 'डोगरी', bcp47: 'doi-IN', voiceUiReady: false },
  { code: 'mni', name: 'Manipuri', nativeName: 'ꯃꯩꯇꯩꯂꯣꯟ', bcp47: 'mni-IN', voiceUiReady: false },
  { code: 'brx', name: 'Bodo', nativeName: 'बड़ो', bcp47: 'brx-IN', voiceUiReady: false },
  { code: 'sa', name: 'Sanskrit', nativeName: 'संस्कृतम्', bcp47: 'sa-IN', voiceUiReady: false },
];

export type ActiveAssistantLang = 'en' | 'hi' | 'gu';

export function resolveVoiceLanguage(code?: string | null): VoiceLanguageOption {
  const clean = (code ?? '').trim().toLowerCase();
  return VOICE_LANGUAGES.find((l) => l.code === clean) ?? VOICE_LANGUAGES[0];
}

export function normalizeToActiveLang(code?: string | null): ActiveAssistantLang {
  const clean = (code ?? '').trim().toLowerCase();
  if (clean === 'gu') return 'gu';
  if (clean === 'en') return 'en';
  return 'hi';
}

const DEVANAGARI_DIGITS = '०१२३४५६७८९';
const GUJARATI_DIGITS = '૦૧૨૩૪૫૬૭૮૯';

const SPOKEN_NUMBER_WORDS: Record<string, string> = {
  ek: '1',
  do: '2',
  be: '2',
  teen: '3',
  tran: '3',
  char: '4',
  paanch: '5',
  panch: '5',
  chhah: '6',
  chha: '6',
  saat: '7',
  aath: '8',
  nau: '9',
  das: '10',
  pandrah: '15',
  bees: '20',
  vis: '20',
  tees: '30',
  pachas: '50',
  sau: '100',
  so: '100',
  एक: '1',
  दो: '2',
  तीन: '3',
  चार: '4',
  पांच: '5',
  पाँच: '5',
  दस: '10',
  बीस: '20',
  पचास: '50',
  सौ: '100',
  એક: '1',
  બે: '2',
  ત્રણ: '3',
  ચાર: '4',
  પાંચ: '5',
  દસ: '10',
  વીસ: '20',
  પચાસ: '50',
  સો: '100',
};

/**
 * Normalize Indian voice/text transcripts:
 * - Converts Devanagari (०-९) & Gujarati (૦-૯) numerals to ASCII digits
 * - Strips currency symbols/commas inside numbers (e.g. "₹2,000" -> "2000")
 * - Normalizes common spoken Hindi/Gujarati number words when adjacent to units/nouns
 */
export function normalizeTranscript(raw: string): string {
  let text = raw.normalize('NFKC').trim();

  // Convert Indic digits to ASCII digits
  let converted = '';
  for (const ch of text) {
    const devIdx = DEVANAGARI_DIGITS.indexOf(ch);
    const gujIdx = GUJARATI_DIGITS.indexOf(ch);
    if (devIdx >= 0) converted += String(devIdx);
    else if (gujIdx >= 0) converted += String(gujIdx);
    else converted += ch;
  }
  text = converted;

  // Normalize comma-separated Indian rupee numbers e.g. ₹2,000 or Rs. 1,50,000
  text = text.replace(/(?:₹|rs\.?|inr)\s*/gi, '₹');
  text = text.replace(/(\d),(\d)/g, '$1$2');
  text = text.replace(/(\d),(\d)/g, '$1$2');

  // Replace standalone spoken number words (e.g. "das packet" -> "10 packet")
  text = text
    .split(/\s+/)
    .map((tok) => {
      const lower = tok.toLowerCase().replace(/[.,।?!]/g, '');
      return SPOKEN_NUMBER_WORDS[lower] ?? tok;
    })
    .join(' ');

  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Auto-detect input language from Unicode script or common Romanized tokens.
 * Extensible to any language without restricting to 3 languages.
 */
export function detectInputLanguage(text: string): string {
  const raw = text.trim();
  if (/[\u0900-\u097F]/.test(raw)) return 'hi';
  if (/[\u0A80-\u0AFF]/.test(raw)) return 'gu';
  if (/[\u0980-\u09FF]/.test(raw)) return 'bn';
  if (/[\u0B80-\u0BFF]/.test(raw)) return 'ta';
  if (/[\u0C00-\u0C7F]/.test(raw)) return 'te';
  if (/[\u0C80-\u0CFF]/.test(raw)) return 'kn';
  if (/[\u0D00-\u0D7F]/.test(raw)) return 'ml';
  if (/[\u0A00-\u0A7F]/.test(raw)) return 'pa';
  if (/[\u0600-\u06FF]/.test(raw)) return 'ur';
  if (/[\u0B00-\u0B7F]/.test(raw)) return 'or';
  if (/\b(aaje|vechya|napho|ketla|aavya|kharcho|lidha)\b/i.test(raw)) return 'gu';
  if (/\b(aaj|bechi|kharida|kitna|kitni|paisa|udhaar|bacha|munafa)\b/i.test(raw)) return 'hi';
  return 'en';
}
