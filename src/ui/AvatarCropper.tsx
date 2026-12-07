import { motion, useMotionValue } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { useT } from '../lib/i18n'
import { cropSquare, isImage, loadImage } from '../lib/image'
import { supabase } from '../lib/supabase'
import { errKey } from '../lib/errors'
import { Button } from './Button'
import { Sheet } from './Sheet'
import { useToast } from './Toast'

const S = 280

/** pick → crop square → compress → upload to avatars/<uid>/avatar-<ts>.jpg → master_update_profile(p_avatar) */
export function useAvatarUpload(onDone: (url: string) => void) {
  const { t } = useT()
  const toast = useToast()
  const input = useRef<HTMLInputElement | null>(null)
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [busy, setBusy] = useState(false)

  const pick = () => input.current?.click()
  const onFile = async (f?: File) => {
    if (!f) return
    if (!isImage(f)) { toast.err(t('err.file_type')); return }
    if (f.size > 25 * 1024 * 1024) { toast.err(t('err.file_too_big', { mb: 25 })); return }
    try { setImg(await loadImage(f)) } catch { toast.err(t('err.file_type')) }
  }
  const upload = async (blob: Blob) => {
    setBusy(true)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error('auth')
      const path = `${user.id}/avatar-${Date.now()}.jpg`
      const up = await supabase.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' })
      if (up.error) throw up.error
      const url = supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl
      const { error } = await supabase.rpc('master_update_profile', { p_full_name: null, p_phone: null, p_avatar: url, p_bio: null, p_lang: null })
      if (error) throw error
      setImg(null)
      onDone(url)
    } catch (e) { toast.err(t(errKey(e))) } finally { setBusy(false) }
  }

  const ui = (
    <>
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = '' }} />
      <Sheet open={!!img} onClose={() => !busy && setImg(null)} title={t('ob.cropTitle')}>
        {img && <Cropper img={img} busy={busy} onCancel={() => setImg(null)} onCrop={upload} />}
      </Sheet>
    </>
  )
  return { pick, ui, busy }
}

function Cropper({ img, onCrop, onCancel, busy }: { img: HTMLImageElement; onCrop: (b: Blob) => void; onCancel: () => void; busy: boolean }) {
  const { t } = useT()
  const [zoom, setZoom] = useState(1)
  const x = useMotionValue(0), y = useMotionValue(0)
  const w = img.naturalWidth, h = img.naturalHeight
  const base = S / Math.min(w, h)
  const dw = w * base * zoom, dh = h * base * zoom
  const lim = { x: (dw - S) / 2, y: (dh - S) / 2 }
  useEffect(() => { // keep inside after zoom change
    x.set(Math.max(-lim.x, Math.min(lim.x, x.get()))); y.set(Math.max(-lim.y, Math.min(lim.y, y.get())))
  }, [zoom]) // eslint-disable-line react-hooks/exhaustive-deps
  const done = async () => {
    const cx = 0.5 - x.get() / dw, cy = 0.5 - y.get() / dh
    onCrop(await cropSquare(img, cx, cy, zoom, 640))
  }
  return (
    <div className="col gap-16" style={{ alignItems: 'center' }}>
      <p className="muted small" style={{ textAlign: 'center' }}>{t('ob.cropHint')}</p>
      <div className="cropper" style={{ width: S, height: S }}>
        <motion.img src={img.src} alt="" draggable={false} drag dragConstraints={{ left: -lim.x, right: lim.x, top: -lim.y, bottom: lim.y }} dragElastic={0.05} dragMomentum={false}
          style={{ x, y, width: dw, height: dh, left: (S - dw) / 2, top: (S - dh) / 2 }} />
        <div className="cropper-ring" aria-hidden />
      </div>
      <label className="field" style={{ width: S }}>
        <span className="field-label">{t('ob.zoom')}</span>
        <input type="range" min={1} max={3} step={0.01} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
      </label>
      <div className="row" style={{ width: '100%', gap: 10 }}>
        <Button variant="soft" size="lg" onClick={onCancel} disabled={busy}>{t('common.cancel')}</Button>
        <Button variant="primary" size="lg" block loading={busy} onClick={done}>{t('ob.usePhoto')}</Button>
      </div>
    </div>
  )
}
