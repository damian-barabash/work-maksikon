import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { ChevronLeft, ChevronRight, ImageOff, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../lib/i18n'

export type Photo = { key: string; url: string | null }

/** thumbnail grid; tap → full-screen lightbox. Missing/broken images degrade to a placeholder tile. */
export function PhotoGrid({ photos, loading, size = 84 }: { photos: Photo[]; loading?: boolean; size?: number }) {
  const [open, setOpen] = useState<number | null>(null)
  const [broken, setBroken] = useState<Set<string>>(new Set())
  const { t } = useT()
  if (loading) return <div className="thumbs">{photos.map((p) => <span key={p.key} className="thumb sk" style={{ width: size, height: size }} />)}</div>
  const ok = (p: Photo) => !!p.url && !broken.has(p.key)
  return (
    <>
      <div className="thumbs">
        {photos.map((p, i) => ok(p) ? (
          <button key={p.key} type="button" className="thumb" style={{ width: size, height: size }} onClick={() => setOpen(i)} aria-label={t('rz.photoN', { n: i + 1, total: photos.length })}>
            <img src={p.url!} alt="" loading="lazy" onError={() => setBroken((s) => new Set(s).add(p.key))} />
          </button>
        ) : (
          <span key={p.key} className="thumb thumb-missing" style={{ width: size, height: size }} title={t('rz.photoMissing')}><ImageOff size={18} /></span>
        ))}
      </div>
      <Lightbox photos={photos.filter(ok)} index={open === null ? null : photos.filter(ok).indexOf(photos[open])} onClose={() => setOpen(null)} />
    </>
  )
}

export function Lightbox({ photos, index, onClose }: { photos: Photo[]; index: number | null; onClose: () => void }) {
  const { t } = useT()
  const reduce = useReducedMotion()
  const [i, setI] = useState(index ?? 0)
  useEffect(() => { if (index !== null && index >= 0) setI(index) }, [index])
  const open = index !== null && index >= 0 && photos.length > 0
  const go = useCallback((d: number) => setI((x) => (x + d + photos.length) % photos.length), [photos.length])
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose() }
      if (e.key === 'ArrowRight') go(1)
      if (e.key === 'ArrowLeft') go(-1)
    }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [open, go, onClose])
  const cur = photos[Math.min(i, photos.length - 1)]
  return createPortal(
    <AnimatePresence>
      {open && cur && (
        <motion.div className="lightbox" role="dialog" aria-modal="true" aria-label={t('rz.photoN', { n: i + 1, total: photos.length })}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduce ? 0 : 0.18 }} onClick={onClose}>
          <motion.img key={cur.key} src={cur.url!} alt="" onClick={(e) => e.stopPropagation()}
            initial={reduce ? false : { opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.18 }} />
          <button type="button" className="lb-btn lb-close" onClick={onClose} aria-label={t('common.close')}><X /></button>
          {photos.length > 1 && (
            <>
              <button type="button" className="lb-btn lb-prev" onClick={(e) => { e.stopPropagation(); go(-1) }} aria-label={t('common.prev')}><ChevronLeft /></button>
              <button type="button" className="lb-btn lb-next" onClick={(e) => { e.stopPropagation(); go(1) }} aria-label={t('common.next')}><ChevronRight /></button>
              <div className="lb-count">{i + 1} / {photos.length}</div>
            </>
          )}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
