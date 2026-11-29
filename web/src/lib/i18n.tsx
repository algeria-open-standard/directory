import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

import { ar } from '@/i18n/ar'
import { en, type Key } from '@/i18n/en'

// Two languages, English and Arabic. The page takes its direction from the
// language; what a machine reads (a key, a command) keeps its own.

export type Lang = 'en' | 'ar'
const tables: Record<Lang, Record<Key, string>> = { en, ar }
const STORE = 'aos.lang'

interface I18n {
  lang: Lang
  dir: 'ltr' | 'rtl'
  setLang: (lang: Lang) => void
  t: (key: Key, vars?: Record<string, string | number>) => string
  /** A text the server gave in both languages. */
  pick: (text: { en: string; ar: string }) => string
}

const Ctx = createContext<I18n | null>(null)

function first(): Lang {
  const kept = localStorage.getItem(STORE)
  if (kept === 'en' || kept === 'ar') return kept
  return navigator.language.toLowerCase().startsWith('ar') ? 'ar' : 'en'
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(first)
  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'
  }, [lang])
  const setLang = useCallback((next: Lang) => {
    localStorage.setItem(STORE, next)
    setLangState(next)
  }, [])
  const value = useMemo<I18n>(
    () => ({
      lang,
      dir: lang === 'ar' ? 'rtl' : 'ltr',
      setLang,
      t: (key, vars) => {
        let text = tables[lang][key] ?? en[key] ?? key
        if (vars) for (const [name, v] of Object.entries(vars)) text = text.replaceAll(`{${name}}`, String(v))
        return text
      },
      pick: (text) => text[lang] || text.en,
    }),
    [lang, setLang],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useI18n(): I18n {
  const value = useContext(Ctx)
  if (!value) throw new Error('useI18n outside of I18nProvider')
  return value
}

/** A date as people write it in the language of the page. */
export function useDates() {
  const { lang } = useI18n()
  return useMemo(() => {
    const locale = lang === 'ar' ? 'ar-DZ' : 'en-GB'
    const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    const moment = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    // the day as a table writes it: the same letters as `moment`, without the hour
    const date = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    return {
      day: (iso: string | null | undefined) => (iso ? day.format(new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso)) : ''),
      date: (iso: string | null | undefined) => (iso ? date.format(new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso)) : ''),
      moment: (iso: string | null | undefined) => (iso ? moment.format(new Date(iso)) : ''),
    }
  }, [lang])
}
