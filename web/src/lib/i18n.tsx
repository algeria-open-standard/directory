import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'

import { ar } from '@/i18n/ar'
import { en, type Key } from '@/i18n/en'

// Two languages, English and Arabic. The page takes its direction from the
// language; what a machine reads (a key, a command) keeps its own.

export type Lang = 'en' | 'ar'
const tables: Record<Lang, Record<Key, string>> = { en, ar }
const STORE = 'aos.lang'

/*
 * Changing the language turns the whole page: its texts, its direction, its
 * faces. Done at once, it jumps, and the letters of the other language arrive
 * in a stand-in face before their own. So it is done in three moments: a line
 * runs along the top of the page while the faces of the other language are
 * fetched, the page then fades from one language into the other, and the
 * line leaves. Whoever asked the system for less motion gets the change at once.
 */

/** The faces a language is set in: asked for before the page turns, so that no letter is shown in a stand-in. */
const FACES: Record<Lang, [font: string, sample: string][]> = {
  en: [
    ['560 1em "Fraunces Variable"', 'a'],
    ['italic 560 1em "Fraunces Variable"', 'a'],
    ['400 1em "IBM Plex Sans"', 'a'],
    ['500 1em "IBM Plex Sans"', 'a'],
    ['600 1em "IBM Plex Sans"', 'a'],
  ],
  ar: [
    ['600 1em "Reem Kufi Variable"', 'ع'],
    ['400 1em "IBM Plex Sans Arabic"', 'ع'],
    ['500 1em "IBM Plex Sans Arabic"', 'ع'],
    ['600 1em "IBM Plex Sans Arabic"', 'ع'],
  ],
}
/** How long the line is given to be seen, and how long the faces are waited for at most, in milliseconds. */
const SEEN = 260
const PATIENCE = 1500
const pause = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms))
const faces = (lang: Lang) => Promise.race([Promise.all(FACES[lang].map(([font, sample]) => document.fonts.load(font, sample))), pause(PATIENCE)]).catch(() => undefined)
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

type Turn = 'idle' | 'on' | 'done'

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
  const [turn, setTurn] = useState<Turn>('idle')
  // what the page is in, or is turning to: a second press meanwhile is not a second turn
  const heading = useRef(lang)
  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'
  }, [lang])
  const setLang = useCallback((next: Lang) => {
    if (heading.current === next) return
    heading.current = next
    localStorage.setItem(STORE, next)
    // the page takes its language and its direction in the same breath as its texts
    const swap = () => {
      if (heading.current !== next) return
      document.documentElement.lang = next
      document.documentElement.dir = next === 'ar' ? 'rtl' : 'ltr'
      flushSync(() => setLangState(next))
    }
    if (still()) {
      swap()
      return
    }
    const leave = () => {
      setTurn('done')
      window.setTimeout(() => setTurn((now) => (now === 'done' ? 'idle' : now)), 450)
    }
    setTurn('on')
    void Promise.all([faces(next), pause(SEEN)]).then(() => {
      if (typeof document.startViewTransition !== 'function') {
        swap()
        leave()
        return
      }
      const fade = document.startViewTransition(swap)
      // a second press cuts the fade short: that is no fault
      fade.ready.catch(() => undefined)
      fade.finished.then(leave, leave)
    })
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
  return (
    <Ctx.Provider value={value}>
      {children}
      {/* the line of a turning page: it runs while the other language is made ready, and leaves once the page has turned */}
      <div className="turning" data-turn={turn} aria-hidden="true" />
    </Ctx.Provider>
  )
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
