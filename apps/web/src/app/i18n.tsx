"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { translate, type Locale } from './translate';
const LanguageContext = createContext<{ locale: Locale; t: (text: string) => string; setLocale: (locale: Locale) => void }>({ locale: 'es', t: text => translate(text, 'es'), setLocale: () => {} });
export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<Locale>('es');
  useEffect(() => { try { if (localStorage.getItem('vantara.language') === 'en') setLocale('en'); } catch {} }, []);
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  const change = useCallback((value: Locale) => { setLocale(value); try { localStorage.setItem('vantara.language', value); } catch {} }, []);
  const t = useCallback((text: string) => translate(text, locale), [locale]);
  const value = useMemo(() => ({locale, t, setLocale: change}), [locale, t, change]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}
export function useI18n() { return useContext(LanguageContext); }
export function LanguageSelector() {
  const { locale, setLocale } = useI18n();
  return <label className="language-selector"><span>{locale === 'es' ? 'Idioma' : 'Language'}</span><select aria-label={locale === 'es' ? 'Idioma' : 'Language'} value={locale} onChange={event => setLocale(event.target.value as Locale)}><option value="es">Español</option><option value="en">English</option></select></label>;
}
