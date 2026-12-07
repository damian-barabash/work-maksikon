import { animate, AnimatePresence, motion, useInView, useReducedMotion } from 'motion/react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { initials } from '../lib/format'
import { statusKey, useT } from '../lib/i18n'
import type { TicketStatus } from '../lib/types'

export function Avatar({ name, url, size }: { name?: string | null; url?: string | null; size?: 'sm' | 'lg' | 'xl' }) {
  const [broken, setBroken] = useState(false)
  return (
    <span className={`avatar${size ? ' ' + size : ''}`} aria-hidden>
      {url && !broken ? <img src={url} alt="" loading="lazy" onError={() => setBroken(true)} /> : initials(name || '')}
    </span>
  )
}

export function StatusBadge({ status, pill }: { status: TicketStatus; pill?: boolean }) {
  const { t } = useT()
  return (
    <motion.span
      key={status} className={`status${pill ? ' pill' : ''}`} style={{ ['--c' as string]: `var(--st-${status})` }}
      initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}
    >
      <span className="dot" />{t(statusKey(status))}
    </motion.span>
  )
}

export function Sk({ w = '100%', h = 16, r, style }: { w?: number | string; h?: number | string; r?: number; style?: React.CSSProperties }) {
  return <div className="sk" style={{ width: w, height: h, borderRadius: r, ...style }} aria-hidden />
}
export function SkRows({ n = 5, h = 52 }: { n?: number; h?: number }) {
  return <div className="col gap-6" aria-busy="true">{Array.from({ length: n }, (_, i) => <Sk key={i} h={h} r={14} />)}</div>
}

export function StripeLoader({ label }: { label?: string }) {
  const { t } = useT()
  return <div className="stripe-loader" role="status"><div className="bar" /><span>{label ?? t('common.loading')}</span></div>
}

export function Empty({ title, text, action, icon }: { title: string; text?: string; action?: ReactNode; icon?: ReactNode }) {
  return (
    <motion.div className="empty" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
      {icon ?? <div className="mark" aria-hidden />}
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {action}
    </motion.div>
  )
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useT()
  return (
    <div className="alert danger" role="alert">
      <div className="grow">
        <div className="strong">{t('err.loadFailed')}</div>
        <div className="small" style={{ opacity: 0.8 }}>{String((error as { message?: string })?.message ?? '')}</div>
      </div>
      {onRetry && <button className="btn btn-sm btn-white" onClick={onRetry}>{t('common.retry')}</button>}
    </div>
  )
}

/** animated number (count-up on first view and on change) */
export function CountUp({ value, format = (n) => String(Math.round(n)), className }: { value: number; format?: (n: number) => string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const prev = useRef(0)
  const inView = useInView(ref, { once: true })
  const reduce = useReducedMotion()
  useEffect(() => {
    const el = ref.current
    if (!el || !inView) return
    if (reduce) { el.textContent = format(value); prev.current = value; return }
    const c = animate(prev.current, value, { duration: 0.9, ease: [0.2, 0.8, 0.2, 1], onUpdate: (v) => { el.textContent = format(v) } })
    prev.current = value
    return () => c.stop()
  }, [value, inView, reduce, format])
  return <span ref={ref} className={className}>{format(reduce ? value : 0)}</span>
}

export function SuccessCheck({ size = 72, color = 'var(--ok)' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 72 72" aria-hidden>
      <motion.circle cx="36" cy="36" r="33" fill="none" stroke={color} strokeWidth="4"
        initial={{ pathLength: 0, opacity: 0 }} animate={{ pathLength: 1, opacity: 1 }} transition={{ duration: 0.45, ease: 'easeOut' }} />
      <motion.path d="M22 37 L32 47 L51 27" fill="none" stroke={color} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"
        initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.35, delay: 0.35, ease: 'easeOut' }} />
    </svg>
  )
}

export function Switch({ checked, onChange, label, disabled, hint }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; disabled?: boolean; hint?: ReactNode }) {
  return (
    <div className="col gap-4">
      <button type="button" role="switch" aria-checked={checked} className="switch" disabled={disabled} onClick={() => onChange(!checked)} style={disabled ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}>
        <span className="track"><motion.span layout className="knob" transition={{ type: 'spring', stiffness: 700, damping: 35 }} /></span>
        {label && <span className="lbl">{label}</span>}
      </button>
      {hint && <span className="hint xs faint" style={{ marginLeft: 58, marginTop: -8 }}>{hint}</span>}
    </div>
  )
}

/** segmented control with shared-layout pill indicator */
export function PillTabs<T extends string>({ value, onChange, items, size, sunk, label }: {
  value: T; onChange: (v: T) => void; items: { id: T; label: ReactNode; icon?: ReactNode; count?: number }[]; size?: 'sm'; sunk?: boolean; label?: string
}) {
  const uid = useId()
  return (
    <div className={`pills${size ? ' ' + size : ''}${sunk ? ' sunk' : ''}`} role="tablist" aria-label={label}>
      {items.map((it) => (
        <button key={it.id} role="tab" aria-selected={value === it.id} className="pill-tab" onClick={() => onChange(it.id)} type="button">
          {value === it.id && <motion.span layoutId={`ind-${uid}`} className="ind" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
          <span>{it.icon}{it.label}{!!it.count && <span className="count">{it.count}</span>}</span>
        </button>
      ))}
    </div>
  )
}

export function Chip({ on, onClick, children, count }: { on?: boolean; onClick?: () => void; children: ReactNode; count?: number }) {
  return (
    <motion.button type="button" className="chip" aria-pressed={!!on} onClick={onClick} whileTap={{ scale: 0.95 }}>
      {children}{count !== undefined && <span className="count">{count}</span>}
    </motion.button>
  )
}

/** fades children in when key changes */
export function Fade({ k, children }: { k: string | number; children: ReactNode }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div key={k} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }}>
        {children}
      </motion.div>
    </AnimatePresence>
  )
}

/** "typing" dots used for live presence */
export function TypingDots() {
  return (
    <span className="typing" aria-hidden>
      {[0, 1, 2].map((i) => (
        <motion.i key={i} animate={{ y: [0, -3, 0], opacity: [0.4, 1, 0.4] }} transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15 }} />
      ))}
    </span>
  )
}
