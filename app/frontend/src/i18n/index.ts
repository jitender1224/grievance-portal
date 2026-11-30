import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

export const LANGS = ['en', 'hi'] as const;
export type Lang = (typeof LANGS)[number];
/** Language names are always shown in their own language (endonyms), so they are not translated. */
export const LANGUAGE_NAMES: Record<Lang, string> = { en: 'English', hi: 'हिन्दी' };

// Each language is its own chunk; only the active one is downloaded (performance budget, plan 04 J6).
const loaders: Record<Lang, () => Promise<{ default: Record<string, unknown> }>> = {
  en: () => import('./en.json'),
  hi: () => import('./hi.json'),
};

/** The language choice lives in a non-sensitive cookie (plan 04 J4): web storage is banned by lint (A2). */
function cookieLang(): Lang {
  const m = /(?:^|;\s*)lang=(en|hi)(?:;|$)/.exec(document.cookie);
  return (m?.[1] as Lang | undefined) ?? 'en';
}

async function ensureLoaded(lng: Lang): Promise<void> {
  if (i18n.hasResourceBundle(lng, 'translation')) return;
  i18n.addResourceBundle(lng, 'translation', (await loaders[lng]()).default);
}

/** Loads (if needed) and switches the language; updates <html lang> and the cookie. */
export async function changeLanguage(lng: Lang): Promise<void> {
  await ensureLoaded(lng);
  await i18n.changeLanguage(lng);
  document.documentElement.lang = lng;
}

export function applyLanguage(lng: Lang): Promise<void> {
  document.cookie = `lang=${lng}; Path=/; Max-Age=31536000; SameSite=Strict; Secure`;
  return changeLanguage(lng);
}

export const currentLang = (): Lang => (i18n.language === 'hi' ? 'hi' : 'en');

const initial = cookieLang();
export const i18nReady = i18n
  .use(initReactI18next)
  .init({ resources: {}, partialBundledLanguages: true, lng: initial, fallbackLng: false, interpolation: { escapeValue: false } })
  .then(() => changeLanguage(initial));

/** Dates in IST, formatted for the active language. */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '';
  return new Intl.DateTimeFormat(currentLang() === 'hi' ? 'hi-IN' : 'en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));
}

export default i18n;
