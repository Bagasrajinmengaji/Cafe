export const TABLE_COUNT = Number(import.meta.env.VITE_TABLE_COUNT || 20);
export const TABLE_LIST = Array.from({ length: TABLE_COUNT }, (_, i) =>
  String(i + 1).padStart(2, '0')
);

export function normalizeTableParam(raw) {
  if (!raw) return '';
  const trimmed = String(raw).trim();
  if (!/^\d{1,3}$/.test(trimmed)) return '';
  const num = Number(trimmed);
  if (!Number.isInteger(num) || num < 1 || num > TABLE_COUNT) return '';
  return String(num).padStart(2, '0');
}

export function formatRupiah(amount) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number(amount || 0));
}

export function formatTime(isoString) {
  if (!isoString) return '';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: 'short',
  }).format(d);
}

export async function apiFetch(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body && !(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  let res;
  try {
    res = await fetch(url, {
      credentials: 'same-origin',
      ...options,
      headers,
    });
  } catch {
    const err = new Error('Koneksi ke server terputus. Periksa jaringan lalu coba lagi.');
    err.code = 'NETWORK_ERROR';
    throw err;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error?.message || `Permintaan gagal (HTTP ${res.status}).`);
    err.status = res.status;
    err.code = data?.error?.code || 'HTTP_ERROR';
    throw err;
  }
  return data;
}

let snapScriptPromise = null;

export function ensureMidtransSnapLoaded() {
  if (typeof window !== 'undefined' && window.snap) {
    return Promise.resolve(window.snap);
  }
  const clientKey = (import.meta.env.VITE_MIDTRANS_CLIENT_KEY || '').trim();
  if (!clientKey || clientKey.includes('REPLACE_ME')) {
    return Promise.resolve(null);
  }
  if (snapScriptPromise) return snapScriptPromise;

  const isProd = import.meta.env.VITE_MIDTRANS_IS_PRODUCTION === 'true';
  const src = isProd
    ? 'https://app.midtrans.com/snap/snap.js'
    : 'https://app.sandbox.midtrans.com/snap/snap.js';

  snapScriptPromise = new Promise((resolve) => {
    const existing = document.querySelector('script[data-midtrans-snap="true"]');
    if (existing) {
      resolve(window.snap || null);
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.dataset.midtransSnap = 'true';
    script.setAttribute('data-client-key', clientKey);
    script.onload = () => resolve(window.snap || null);
    script.onerror = () => {
      snapScriptPromise = null;
      resolve(null);
    };
    document.head.appendChild(script);
  });

  return snapScriptPromise;
}
