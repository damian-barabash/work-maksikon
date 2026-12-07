import { AnimatePresence, motion } from 'motion/react'
import { Bell, Check, Info, X } from 'lucide-react'
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'

type Kind = 'ok' | 'err' | 'info' | 'live'
type ToastT = { id: number; kind: Kind; title: string; sub?: string; action?: { label: string; onClick: () => void }; ttl: number }
type Push = (t: { kind?: Kind; title: string; sub?: string; action?: ToastT['action']; ttl?: number }) => void
const Ctx = createContext<{ push: Push; ok: (title: string, sub?: string) => void; err: (title: string, sub?: string) => void }>(null!)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<ToastT[]>([])
  const idRef = useRef(1)
  const remove = useCallback((id: number) => setList((l) => l.filter((x) => x.id !== id)), [])
  const push = useCallback<Push>((t) => {
    const id = idRef.current++
    const kind = t.kind ?? 'info'
    const ttl = t.ttl ?? (kind === 'err' ? 6500 : kind === 'live' ? 8000 : 3200)
    setList((l) => [...l.slice(-3), { id, kind, title: t.title, sub: t.sub, action: t.action, ttl }])
    window.setTimeout(() => remove(id), ttl)
  }, [remove])
  const value = useMemo(() => ({
    push,
    ok: (title: string, sub?: string) => push({ kind: 'ok', title, sub }),
    err: (title: string, sub?: string) => push({ kind: 'err', title, sub }),
  }), [push])
  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        <AnimatePresence initial={false}>
          {list.map((t) => (
            <motion.div
              key={t.id} layout className={`toast ${t.kind === 'live' ? 'info' : t.kind}`}
              initial={{ opacity: 0, y: 24, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: 40, transition: { duration: 0.18 } }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              drag="x" dragConstraints={{ left: 0, right: 0 }} dragElastic={0.6}
              onDragEnd={(_, i) => { if (Math.abs(i.offset.x) > 80) remove(t.id) }}
            >
              <span className="ic">
                {t.kind === 'ok' ? <Check /> : t.kind === 'err' ? <X /> : t.kind === 'live' ? <Bell /> : <Info />}
              </span>
              <div className="t-body">
                <div className="t-title">{t.title}</div>
                {t.sub && <div className="t-sub">{t.sub}</div>}
              </div>
              {t.action && <button className="t-act" onClick={() => { t.action!.onClick(); remove(t.id) }}>{t.action.label}</button>}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </Ctx.Provider>
  )
}
export const useToast = () => useContext(Ctx)
