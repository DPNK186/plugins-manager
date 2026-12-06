export const DEFAULT_LOCALE = 'en';
export const SUPPORTED_LOCALES = ['en', 'vi'];

let currentLocale = DEFAULT_LOCALE;
let enDictionary = {};
let activeDictionary = {};
let basicsDictionaries = {};
let basicsInFlight = {};

function syncLocaleGlobals() {
  globalThis.__AGY_LANG__ = currentLocale;
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = currentLocale;
  }
}

/**
 * Sets in-memory locale dictionaries (useful for tests or preloaded hydration).
 */
export function setLocaleDictionaries({ en = {}, active = {}, lang = DEFAULT_LOCALE } = {}) {
  enDictionary = en && typeof en === 'object' ? { ...en } : {};
  activeDictionary = active && typeof active === 'object' ? { ...active } : { ...enDictionary };
  currentLocale = SUPPORTED_LOCALES.includes(lang) ? lang : DEFAULT_LOCALE;
  syncLocaleGlobals();
}

/**
 * Returns the currently active locale code ('en' or 'vi').
 */
export function getCurrentLocale() {
  return currentLocale;
}

/**
 * Sets or clears an on-demand Basics 101 locale dictionary in memory.
 */
export function setBasicsDictionary(lang, dict) {
  if (!lang) return;
  if (dict && typeof dict === 'object') {
    basicsDictionaries[lang] = { ...dict };
  } else {
    delete basicsDictionaries[lang];
  }
}

/**
 * Returns true when the on-demand Basics 101 dictionary is ready for the given locale.
 */
export function hasLoadedBasicsLocale(lang = currentLocale) {
  const target = SUPPORTED_LOCALES.includes(lang) ? lang : DEFAULT_LOCALE;
  return target === DEFAULT_LOCALE || Boolean(basicsDictionaries[target]);
}

/**
 * Returns true once locale dictionaries have been loaded or hydrated.
 */
export function hasLoadedLocale() {
  return Object.keys(enDictionary).length > 0;
}

/**
 * Loads English fallback dictionary and the requested locale from `/locales/<lang>.json`.
 */
export async function loadLocale(lang = DEFAULT_LOCALE, { fetchImpl = globalThis.fetch } = {}) {
  const requested = SUPPORTED_LOCALES.includes(lang) ? lang : DEFAULT_LOCALE;
  if (typeof fetchImpl !== 'function') {
    return { lang: currentLocale, dict: activeDictionary };
  }

  if (Object.keys(enDictionary).length === 0) {
    try {
      const enRes = await fetchImpl('/locales/en.json');
      if (enRes.ok) {
        enDictionary = await enRes.json();
      }
    } catch {
      // Keep empty fallback if offline/unit test
    }
  }

  if (requested === DEFAULT_LOCALE) {
    activeDictionary = { ...enDictionary };
    currentLocale = DEFAULT_LOCALE;
  } else {
    try {
      const res = await fetchImpl(`/locales/${encodeURIComponent(requested)}.json`);
      if (res.ok) {
        activeDictionary = await res.json();
        currentLocale = requested;
      } else {
        activeDictionary = { ...enDictionary };
        currentLocale = DEFAULT_LOCALE;
      }
    } catch {
      activeDictionary = { ...enDictionary };
      currentLocale = DEFAULT_LOCALE;
    }
  }

  syncLocaleGlobals();

  return { lang: currentLocale, dict: activeDictionary };
}

/**
 * Loads an on-demand Basics 101 locale dictionary from `/locales/basics-<lang>.json`.
 */
export async function loadBasicsLocale(lang = currentLocale, { fetchImpl = globalThis.fetch } = {}) {
  const requested = SUPPORTED_LOCALES.includes(lang) ? lang : DEFAULT_LOCALE;
  if (requested === DEFAULT_LOCALE || basicsDictionaries[requested] || typeof fetchImpl !== 'function') {
    return { lang: requested, dict: basicsDictionaries[requested] || {} };
  }
  if (!basicsInFlight[requested]) {
    basicsInFlight[requested] = (async () => {
      try {
        const res = await fetchImpl(`/locales/basics-${encodeURIComponent(requested)}.json`);
        if (res.ok) {
          const data = await res.json();
          if (data && typeof data === 'object') {
            basicsDictionaries[requested] = data;
          }
        }
      } catch {
        // Keep English fallback gracefully
      } finally {
        delete basicsInFlight[requested];
      }
      return { lang: requested, dict: basicsDictionaries[requested] || {} };
    })();
  }
  return basicsInFlight[requested];
}

function interpolateVars(raw, vars = {}) {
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

/**
 * Translates a dotted key with English fallback, optional explicit fallback, and `{var}` interpolation.
 */
export function t(key, vars = {}, fallback = null) {
  const raw =
    Object.prototype.hasOwnProperty.call(activeDictionary, key)
      ? activeDictionary[key]
      : Object.prototype.hasOwnProperty.call(enDictionary, key)
        ? enDictionary[key]
        : typeof fallback === 'string'
          ? fallback
          : key;

  return interpolateVars(raw, vars);
}

/**
 * Translates a dotted key with an explicit English fallback (safe in unit tests without loaded locales).
 */
export function tr(key, fallback, vars = {}) {
  return t(key, vars, fallback);
}

/**
 * Translates a Basics 101 key using the on-demand Basics dictionary for non-English locales.
 */
export function tb(key, fallback, vars = {}) {
  if (currentLocale !== DEFAULT_LOCALE) {
    const basicsDict = basicsDictionaries[currentLocale];
    if (basicsDict && Object.prototype.hasOwnProperty.call(basicsDict, key)) {
      return interpolateVars(basicsDict[key], vars);
    }
    if (Object.prototype.hasOwnProperty.call(activeDictionary, key)) {
      return interpolateVars(activeDictionary[key], vars);
    }
  }
  const raw =
    typeof fallback === 'string'
      ? fallback
      : Object.prototype.hasOwnProperty.call(enDictionary, key)
        ? enDictionary[key]
        : key;
  return interpolateVars(raw, vars);
}

/**
 * Applies translations to DOM nodes tagged with `data-i18n*` attributes.
 */
export function applyStaticTranslations(rootEl = globalThis.document) {
  if (!rootEl || typeof rootEl.querySelectorAll !== 'function') return;

  rootEl.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (!key) return;
    const translated = t(key);
    if (translated !== key) {
      el.textContent = translated;
    }
  });

  rootEl.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const key = el.getAttribute('data-i18n-placeholder');
    if (!key) return;
    const translated = t(key);
    if (translated !== key) {
      el.setAttribute('placeholder', translated);
    }
  });

  rootEl.querySelectorAll('[data-i18n-tooltip]').forEach((el) => {
    const key = el.getAttribute('data-i18n-tooltip');
    if (!key) return;
    const translated = t(key);
    if (translated !== key) {
      el.setAttribute('data-tooltip', translated);
    }
  });

  rootEl.querySelectorAll('[data-i18n-title]').forEach((el) => {
    const key = el.getAttribute('data-i18n-title');
    if (!key) return;
    const translated = t(key);
    if (translated !== key) {
      el.setAttribute('title', translated);
    }
  });

  rootEl.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    const key = el.getAttribute('data-i18n-aria');
    if (!key) return;
    const translated = t(key);
    if (translated !== key) {
      el.setAttribute('aria-label', translated);
    }
  });

  rootEl.querySelectorAll('[data-i18n-aria-label]').forEach((el) => {
    const key = el.getAttribute('data-i18n-aria-label');
    if (!key) return;
    const translated = t(key);
    if (translated !== key) {
      el.setAttribute('aria-label', translated);
    }
  });

  if (typeof document !== 'undefined' && rootEl === document) {
    const titleText = t('app.title', {}, document.title);
    if (titleText && titleText !== 'app.title') {
      document.title = titleText;
    }
  }
}
