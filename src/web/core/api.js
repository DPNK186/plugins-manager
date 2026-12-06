import { tr } from '../components/i18n.js';

export function resolveApiPath(url) {
  const raw = String(url ?? '');
  if (raw === '/api' || raw.startsWith('/api/')) {
    return `.${raw}`;
  }
  return raw;
}

function withLangHeader(options = {}) {
  const lang = globalThis.__AGY_LANG__;
  if (!lang) return options;
  const next = { ...options };
  if (typeof Headers !== 'undefined') {
    const headers = new Headers(next.headers || {});
    if (!headers.has('X-App-Lang')) {
      headers.set('X-App-Lang', String(lang));
    }
    next.headers = headers;
  } else {
    next.headers = { 'X-App-Lang': String(lang), ...(next.headers || {}) };
  }
  return next;
}

export async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const targetUrl = resolveApiPath(url);
  const activeFetch =
    typeof window !== 'undefined' && typeof window.fetch === 'function'
      ? window.fetch.bind(window)
      : fetch;
  const mergedOptions = withLangHeader(options);
  if (mergedOptions?.signal) {
    return activeFetch(targetUrl, mergedOptions);
  }
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const nextOptions = controller ? { ...mergedOptions, signal: controller.signal } : { ...mergedOptions };
  let reqPromise;
  try {
    reqPromise = Promise.resolve(activeFetch(targetUrl, nextOptions));
  } catch (err) {
    if (controller && nextOptions.signal) {
      delete nextOptions.signal;
      reqPromise = Promise.resolve(activeFetch(targetUrl, nextOptions));
    } else {
      throw err;
    }
  }
  let timerId = null;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => {
      try {
        controller?.abort();
      } catch {}
      reject(
        new Error(
          tr('errors.timeoutLocalManager', 'Timed out after {seconds}s while connecting to the local manager.', {
            seconds: Math.round(timeoutMs / 1000),
          })
        )
      );
    }, timeoutMs);
  });
  return Promise.race([reqPromise, timeoutPromise]).finally(() => {
    if (timerId !== null) clearTimeout(timerId);
  });
}

export async function fetchJson(url, options = {}, timeoutMs = 12000) {
  const res = await fetchWithTimeout(url, options, timeoutMs);
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    throw new Error(data?.error || tr('errors.requestFailed', 'Request failed.'));
  }
  return data;
}

export async function postJson(url, payload, timeoutMs = 15000) {
  const res = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    timeoutMs
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || tr('errors.actionFailed', 'Action failed.'));
  return data;
}

export async function deleteJson(url, fallbackError = null, timeoutMs = 15000) {
  const res = await fetchWithTimeout(url, { method: 'DELETE' }, timeoutMs);
  const out = await res.json();
  if (!res.ok) throw new Error(out.error || fallbackError || tr('errors.deleteFailed', 'Delete failed.'));
  return out;
}

export function persistCollapsedCard(cardKey, isCollapsed, scanRef) {
  if (!cardKey) return;
  if (scanRef) {
    if (!scanRef.preferences) scanRef.preferences = {};
    scanRef.preferences.collapsedCards = {
      ...(scanRef.preferences.collapsedCards || {}),
      [cardKey]: Boolean(isCollapsed),
    };
  }
  postJson('./api/preferences', { collapsedCards: { [cardKey]: Boolean(isCollapsed) } }).catch(() => {});
}
