import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCALES_DIR = path.resolve(__dirname, '../../locales');

function loadLocaleSync(lang) {
  try {
    const raw = readFileSync(path.join(LOCALES_DIR, `${lang}.json`), 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

let cachedDicts = null;

function getDicts() {
  if (!cachedDicts) {
    cachedDicts = {
      en: loadLocaleSync('en'),
      vi: loadLocaleSync('vi'),
    };
  }
  return cachedDicts;
}

/**
 * Reloads cached server locale dictionaries (used in tests if locale files change).
 */
export function resetServerLocaleCache() {
  cachedDicts = null;
}

/**
 * Normalizes a requested language tag to 'en' or 'vi'.
 */
export function normalizeLang(raw) {
  return /^vi\b/i.test(String(raw || '').trim()) ? 'vi' : 'en';
}

/**
 * Resolves the active request language from `?lang=`, `X-App-Lang`, or saved preferences.
 */
export function resolveRequestLang(req, url, prefs = null) {
  const fromQuery = url?.searchParams?.get?.('lang');
  const fromHeader = req?.headers?.['x-app-lang'];
  const fromPrefs = prefs?.language;
  return normalizeLang(fromQuery || fromHeader || fromPrefs || 'en');
}

/**
 * Translates a dotted key for server responses using `lang` ('en' | 'vi'), English fallback, and `{var}` interpolation.
 */
export function ts(lang, key, vars = {}, fallback = null) {
  const dicts = getDicts();
  const normalized = normalizeLang(lang);
  const active = normalized === 'vi' ? dicts.vi : dicts.en;
  const raw =
    Object.prototype.hasOwnProperty.call(active, key)
      ? active[key]
      : Object.prototype.hasOwnProperty.call(dicts.en, key)
        ? dicts.en[key]
        : typeof fallback === 'string'
          ? fallback
          : key;

  let out = String(raw);
  if (vars && typeof vars === 'object') {
    out = out.replace(/\{([A-Za-z0-9_]+)\}/g, (full, name) =>
      Object.prototype.hasOwnProperty.call(vars, name) && vars[name] !== undefined
        ? String(vars[name])
        : full
    );
  }
  return out;
}
