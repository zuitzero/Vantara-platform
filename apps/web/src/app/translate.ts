import catalog from './translations.json' with { type: 'json' };
const spanish: Record<string, string> = catalog;
export type Locale = 'es' | 'en';
// Translate UI copy only. Never pass guest messages, names, IDs, API payloads or enums used in writes.
export function translate(text: string, locale: Locale): string {
  if (locale === 'en') return text;
  const key = text.trim();
  const value = spanish[key] ?? spanish[key.replaceAll(' ', '_')];
  return value === undefined ? text : text.replace(key, value);
}
export function requestStatusNotice(title: string, status: string, locale: Locale): string {
  return locale === 'es' ? `Tu solicitud «${title}» ahora está ${translate(status, locale).toLowerCase()}.` : `Your request "${title}" is now ${status.replaceAll('_', ' ').toLowerCase()}.`;
}

export function relativeAge(value: string, locale: Locale, now = Date.now()): string {
  const elapsed = Math.max(0, (now - new Date(value).getTime()) / 1000);
  if (!Number.isFinite(elapsed)) return '—';
  if (elapsed < 60) return locale === 'es' ? 'Hace un momento' : 'Just now';
  const [amount, unit] = elapsed < 3600 ? [Math.floor(elapsed / 60), 'minute'] as const : elapsed < 86400 ? [Math.floor(elapsed / 3600), 'hour'] as const : [Math.floor(elapsed / 86400), 'day'] as const;
  return new Intl.RelativeTimeFormat(locale === 'es' ? 'es-MX' : 'en', { numeric: 'auto' }).format(-amount, unit);
}
