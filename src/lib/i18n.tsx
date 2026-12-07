import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react'
import { D, type DictKey } from './dict'
import type { Lang, TicketStatus } from './types'

const IDX: Record<Lang, number> = { pl: 0, en: 1, ru: 2 }
export type TFn = (key: DictKey, vars?: Record<string, string | number>) => string

function translate(lang: Lang, key: DictKey, vars?: Record<string, string | number>) {
  const row = D[key] as readonly string[] | undefined
  let s = row ? row[IDX[lang]] ?? row[0] : key
  if (vars) {
    // plural: {n:one|few|many} (pl/ru rules; en uses one|other)
    s = s.replace(/\{(\w+):([^}]*)\}/g, (_, k: string, forms: string) => {
      const n = Number(vars[k]); const f = forms.split('|')
      const cat = new Intl.PluralRules(lang).select(n)
      const w = cat === 'one' ? f[0] : cat === 'few' ? f[1] ?? f[f.length - 1] : f[f.length - 1]
      return `${vars[k]} ${w}`
    })
    for (const k in vars) s = s.split(`{${k}}`).join(String(vars[k]))
  }
  return s
}

const Ctx = createContext<{ lang: Lang; t: TFn }>({ lang: 'pl', t: (k, v) => translate('pl', k, v) })

export function I18nProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  const t = useCallback<TFn>((k, v) => translate(lang, k, v), [lang])
  const value = useMemo(() => ({ lang, t }), [lang, t])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
export const useT = () => useContext(Ctx)
export const statusKey = (s: TicketStatus) => `status.${s}` as DictKey
export const LANGS: { id: Lang; label: string }[] = [
  { id: 'pl', label: 'Polski' }, { id: 'en', label: 'English' }, { id: 'ru', label: 'Русский' },
]
/** pick localized text from {pl,en,ru} jsonb with fallbacks */
export function pickL(x: Partial<Record<Lang, string>> | null | undefined, lang: Lang) {
  if (!x) return ''
  return x[lang] || x.pl || x.en || x.ru || ''
}
