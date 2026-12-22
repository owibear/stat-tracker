// Money is always an integer number of cents. Nothing here uses floating-point arithmetic on amounts.

/**
 * Parses text such as "1,234.56", "$12", "(40.00)", "40.00-", "-40", "12.50 CR" into cents.
 * Returns null when the text is not a clean amount, so callers can report it instead of guessing.
 * @param {string|number|null|undefined} text
 * @returns {number|null}
 */
export function parseCents(text) {
  let s = String(text ?? '').trim().replace(/[\u2212\u2013]/g, '-');
  if (!s) return null;
  let sign = 1;
  if (/^\(.*\)$/.test(s)) { sign = -1; s = s.slice(1, -1); }
  s = s.replace(/[\s\u00a0\u202f]/g, '').replace(/CAD|USD|C\$|US\$|\$|€|£/gi, '');
  if (/CR$/i.test(s)) s = s.slice(0, -2);
  else if (/DR$/i.test(s)) { s = s.slice(0, -2); sign = -sign; }
  if (/-$/.test(s)) { sign = -sign; s = s.slice(0, -1); }
  if (/^[+-]/.test(s)) { if (s[0] === '-') sign = -sign; s = s.slice(1); }
  if (/^\d{1,3}(\.\d{3})*,\d{1,2}$/.test(s) || /^\d+,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(s)) s = s.replace(/,/g, '');
  const m = /^(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m || (!m[1] && !m[2])) return null;
  const frac = m[2] || '';
  if (frac.length > 2 && /[1-9]/.test(frac.slice(2))) return null;
  const cents = Number(m[1] || '0') * 100 + Number((frac + '00').slice(0, 2));
  if (!Number.isSafeInteger(cents)) return null;
  return cents === 0 ? 0 : sign * cents;
}

/** Cents to a plain editable string: -123456 -> "-1234.56". */
export function centsToInput(cents) {
  if (cents == null) return '';
  const a = Math.abs(cents);
  return `${cents < 0 ? '-' : ''}${Math.floor(a / 100)}.${String(a % 100).padStart(2, '0')}`;
}

/** Cents to display text: -123456 -> "-$1,234.56". Built from integers, not a float. */
export function formatMoney(cents, { currency = 'CAD', plus = false, whole = false } = {}) {
  if (cents == null) return '—';
  let a = Math.abs(cents);
  let sign = cents < 0 ? '−' : plus && cents > 0 ? '+' : '';
  if (whole) { a = Math.round(a / 100) * 100; if (a === 0) sign = ''; }
  const dollars = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const body = whole ? dollars : `${dollars}.${String(a % 100).padStart(2, '0')}`;
  return `${sign}$${body}${currency === 'CAD' ? '' : ' ' + currency}`;
}

/** Compact axis text: 1234500 -> "$12.3K". */
export function formatCompact(cents) {
  const d = Math.abs(cents) / 100;
  const sign = cents < 0 ? '−' : '';
  const trim = (n) => n.toFixed(1).replace(/\.0$/, '');
  if (d >= 1e6) return `${sign}$${trim(d / 1e6)}M`;
  if (d >= 1e4) return `${sign}$${trim(d / 1e3)}K`;
  return `${sign}$${String(Math.round(d)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
}

/** A ratio such as 0.1234 to "12.3%". */
export function formatPercent(ratio, { plus = false } = {}) {
  if (ratio == null || !Number.isFinite(ratio)) return '—';
  const v = Math.round(Math.abs(ratio) * 1000) / 10;
  const sign = v === 0 ? '' : ratio < 0 ? '−' : plus ? '+' : '';
  return `${sign}${v.toFixed(1)}%`;
}

/** Parses an exchange rate such as "1.3725" into millionths (1372500), or null. */
export function parseRate(text) {
  const m = /^(\d{1,6})(?:\.(\d{1,6}))?$/.exec(String(text ?? '').trim());
  if (!m) return null;
  const micros = Number(m[1]) * 1e6 + Number(((m[2] || '') + '000000').slice(0, 6));
  return micros > 0 ? micros : null;
}
export const formatRate = (micros) =>
  micros == null ? '' : `${Math.floor(micros / 1e6)}.${String(micros % 1e6).padStart(6, '0')}`.replace(/\.?0+$/, '');

/** Converts cents by a rate in millionths, rounding half away from zero, with exact integer maths. */
export function convertCents(cents, micros) {
  const p = BigInt(cents) * BigInt(micros);
  const half = p < 0n ? -500000n : 500000n;
  return Number((p + half) / 1000000n);
}
