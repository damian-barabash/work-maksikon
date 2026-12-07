import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { X } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../lib/i18n'
import { useIsMobile } from '../lib/hooks'

type Props = {
  open: boolean
  onClose: () => void
  title?: ReactNode
  head?: ReactNode
  children: ReactNode
  footer?: ReactNode
  variant?: 'drawer' | 'modal'
  wide?: boolean
  label?: string
}

let openCount = 0

/** Drawer (right panel on desktop, full screen on mobile) or Modal (centered on desktop, bottom sheet on mobile). */
export function Sheet({ open, onClose, title, head, children, footer, variant = 'modal', wide, label }: Props) {
  const { t } = useT()
  const mobile = useIsMobile()
  const reduce = useReducedMotion()
  const panel = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    if (!open) return
    openCount++
    document.body.style.overflow = 'hidden'
    const prev = document.activeElement as HTMLElement | null
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeRef.current() }
      if (e.key === 'Tab' && panel.current) {
        const f = panel.current.querySelectorAll<HTMLElement>('button:not([disabled]),[href],input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])')
        if (!f.length) return
        const first = f[0], last = f[f.length - 1]
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      }
    }
    document.addEventListener('keydown', onKey)
    const id = window.setTimeout(() => {
      const el = panel.current?.querySelector<HTMLElement>('[data-autofocus]') ?? panel.current
      el?.focus({ preventScroll: true })
    }, 60)
    return () => {
      document.removeEventListener('keydown', onKey)
      window.clearTimeout(id)
      openCount--
      if (openCount <= 0) { openCount = 0; document.body.style.overflow = '' }
      prev?.focus?.({ preventScroll: true })
    }
  }, [open])

  const isDrawer = variant === 'drawer'
  const anim = reduce
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : isDrawer
      ? mobile
        ? { initial: { x: '100%' }, animate: { x: 0 }, exit: { x: '100%' } }
        : { initial: { x: 60, opacity: 0 }, animate: { x: 0, opacity: 1 }, exit: { x: 60, opacity: 0 } }
      : mobile
        ? { initial: { y: '100%' }, animate: { y: 0 }, exit: { y: '100%' } }
        : { initial: { opacity: 0, scale: 0.96, x: '-50%', y: '-46%' }, animate: { opacity: 1, scale: 1, x: '-50%', y: '-50%' }, exit: { opacity: 0, scale: 0.97, x: '-50%', y: '-48%' } }

  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <motion.div key="bd" className="backdrop" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} />
          <motion.div
            key="panel" ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label ?? (typeof title === 'string' ? title : undefined)}
            className={`${isDrawer ? 'drawer' : 'modal'}${wide ? ' wide' : ''}`}
            {...anim}
            transition={{ type: 'spring', stiffness: 380, damping: 36, mass: 0.9 }}
            drag={!isDrawer && mobile && !reduce ? 'y' : false}
            dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 0.6 }}
            dragListener={false}
            style={{ outline: 'none' }}
          >
            {!isDrawer && <div className="sheet-grip" aria-hidden />}
            {(title || head) && (
              <div className="drawer-head">
                {head ?? <h2>{title}</h2>}
                <button className="icon-btn plain" onClick={onClose} aria-label={t('common.close')}><X /></button>
              </div>
            )}
            <div className="drawer-body">{children}</div>
            {footer && <div className="drawer-foot">{footer}</div>}
          </motion.div>
        </>
      )}
    </AnimatePresence>,
    document.body,
  )
}
