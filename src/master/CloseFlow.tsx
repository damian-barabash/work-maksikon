import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Banknote, Camera, CreditCard, ImagePlus, Minus, PackageSearch, Plus, RotateCcw, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../lib/auth'
import { useT } from '../lib/i18n'
import { fmtMoney } from '../lib/format'
import { supabase } from '../lib/supabase'
import { errKey } from '../lib/errors'
import { compressImage, isImage } from '../lib/image'
import { jobPhotoUrl, livePrice, normPrice, usePricePreview } from '../lib/queries'
import { useDebounced, useNow } from '../lib/hooks'
import { Button } from '../ui/Button'
import { Textarea } from '../ui/Field'
import { PriceRows } from '../ui/PriceBox'
import { Switch } from '../ui/misc'
import { useToast } from '../ui/Toast'
import { buzz, patchTicket } from './focus'
import type { PriceBreakdown, Ticket } from '../lib/types'

export type Completed = { number: string; b: PriceBreakdown; method: 'cash' | 'card' }

type Shot = { key: string; path: string | null; preview: string; state: 'up' | 'ok' | 'err'; file?: File }
const MAX = 10
const storeKey = (id: string) => `mk-after-${id}`

/** Closing a job: 1) after-photos (required) → 2) dojazd → 3) payment → master_complete */
export function CloseFlow({ x, onDone }: { x: Ticket; onDone: (c: Completed) => void }) {
  const { t } = useT()
  const { profile } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const reduce = useReducedMotion()
  const now = useNow(30_000)
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [dir, setDir] = useState(1)
  const [busy, setBusy] = useState<string | null>(null)

  // ── photos (uploaded right away; paths survive a reload)
  const [shots, setShots] = useState<Shot[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storeKey(x.id)) ?? '[]') as string[]
      return saved.map((p) => ({ key: p, path: p, preview: jobPhotoUrl(p), state: 'ok' as const }))
    } catch { return [] }
  })
  useEffect(() => {
    localStorage.setItem(storeKey(x.id), JSON.stringify(shots.filter((s) => s.state === 'ok').map((s) => s.path)))
  }, [shots, x.id])
  const cam = useRef<HTMLInputElement>(null)
  const gal = useRef<HTMLInputElement>(null)

  const upload = async (s: Shot) => {
    try {
      if (!s.file) throw new Error('file')
      const blob = await compressImage(s.file, 1600, 0.82)
      const path = `${profile!.id}/${x.id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`
      const up = await supabase.storage.from('job-photos').upload(path, blob, { contentType: 'image/jpeg', upsert: false })
      if (up.error) throw up.error
      setShots((l) => l.map((y) => (y.key === s.key ? { ...y, path, state: 'ok', file: undefined } : y)))
    } catch {
      setShots((l) => l.map((y) => (y.key === s.key ? { ...y, state: 'err' } : y)))
      toast.err(t('fx.uploadFailed'))
    }
  }
  const add = (files: FileList | null) => {
    if (!files?.length) return
    const room = MAX - shots.length
    const list = [...files].filter(isImage).slice(0, Math.max(0, room))
    if ([...files].length > room) toast.err(t('err.too_many_photos'))
    const fresh: Shot[] = list.map((f) => ({ key: `${Date.now()}-${Math.random()}`, path: null, preview: URL.createObjectURL(f), state: 'up', file: f }))
    setShots((l) => [...l, ...fresh])
    fresh.forEach(upload)
  }
  const remove = async (s: Shot) => {
    setShots((l) => l.filter((y) => y.key !== s.key))
    if (s.path) await supabase.storage.from('job-photos').remove([s.path])
  }
  const retry = (s: Shot) => { setShots((l) => l.map((y) => (y.key === s.key ? { ...y, state: 'up' } : y))); upload(s) }
  const ready = shots.filter((s) => s.state === 'ok' && s.path)
  const uploading = shots.some((s) => s.state === 'up')

  // ── dojazd + live price
  const base = usePricePreview(x.id, { dep: `${x.materials_trip}-${x.work_finished_at}` })
  const max = base.data?.travel_max ?? 30
  const [travel, setTravel] = useState<number | null>(null)
  const tv = travel ?? max
  const dTravel = useDebounced(tv, 400)
  const pv = usePricePreview(x.id, { travel: dTravel, dep: `${x.materials_trip}-${x.work_finished_at}` })
  const src = pv.data ?? base.data
  const b = src ? livePrice(src, x, now, tv) : null
  const stepT = max >= 10 ? 5 : 1

  const trip = async (on: boolean) => {
    setBusy('trip')
    patchTicket(qc, x.id, { materials_trip: on })
    const { error } = await supabase.rpc('master_materials_trip', { p_ticket: x.id, p_on: on })
    setBusy(null)
    if (error) { patchTicket(qc, x.id, { materials_trip: !on }); toast.err(t(errKey(error))); return }
    qc.invalidateQueries({ queryKey: ['pricePreview', x.id] })
  }

  // ── payment
  const [method, setMethod] = useState<'cash' | 'card' | null>(null)
  const [note, setNote] = useState('')
  const [receipt, setReceipt] = useState<{ blob: Blob; url: string } | null>(null)
  const rec = useRef<HTMLInputElement>(null)

  const back = async () => {
    if (step > 1) { setDir(-1); setStep((s) => (s - 1) as 1 | 2); return }
    setBusy('undo')
    const { error } = await supabase.rpc('master_finish_work', { p_ticket: x.id, p_undo: true })
    setBusy(null)
    if (error) { toast.err(t(errKey(error))); return }
    patchTicket(qc, x.id, { work_finished_at: null })
    toast.ok(t('fx.backToWork'), t('fx.backToWorkHint'))
  }
  const next = () => { setDir(1); setStep((s) => (s + 1) as 2 | 3) }

  const submit = async () => {
    if (!method) { toast.err(t('err.bad_method')); return }
    if (!ready.length) { setStep(1); toast.err(t('err.photos_required')); return }
    setBusy('submit')
    try {
      let rpath: string | null = null
      if (receipt) {
        rpath = `${profile!.id}/${x.id}-${Date.now()}.jpg`
        const up = await supabase.storage.from('receipts').upload(rpath, receipt.blob, { contentType: 'image/jpeg', upsert: false })
        if (up.error) throw up.error
      }
      const { data, error } = await supabase.rpc('master_complete', {
        p_ticket: x.id, p_travel: tv, p_method: method, p_photos: ready.map((s) => s.path), p_note: note.trim() || null, p_receipt: rpath,
      })
      if (error) throw error
      localStorage.removeItem(storeKey(x.id))
      buzz([80, 50, 80])
      onDone({ number: x.number, b: normPrice(data as Record<string, unknown>)!, method })
      for (const k of ['myTickets', 'reports', 'balances', 'settlements']) qc.invalidateQueries({ queryKey: [k] })
      qc.invalidateQueries({ queryKey: ['ticket', x.id] })
    } catch (e) {
      const k = errKey(e)
      if (k === 'err.photos_required' || k === 'err.bad_photo_path') setStep(1)
      toast.err(t(k))
    } finally { setBusy(null) }
  }

  const slide = reduce ? {} : { initial: { opacity: 0, x: 40 * dir }, animate: { opacity: 1, x: 0 }, exit: { opacity: 0, x: -40 * dir } }
  return (
    <>
      <div className="fx-body">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={step} className="col gap-16" {...slide} transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}>
            {step === 1 && (
              <>
                <div>
                  <h2 className="fx-h">{t('fx.photosTitle')}</h2>
                  <p className="fx-lead">{t('fx.photosText')}</p>
                </div>
                <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { add(e.target.files); e.target.value = '' }} />
                <input ref={gal} type="file" accept="image/*" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = '' }} />
                <div className="fx-shots">
                  {shots.map((s) => (
                    <div key={s.key} className={`fx-shot ${s.state}`}>
                      <img src={s.preview} alt="" onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = 'hidden' }} />
                      {s.state === 'up' && <span className="fx-shot-st"><span className="spin" /></span>}
                      {s.state === 'err' && <button type="button" className="fx-shot-st err" onClick={() => retry(s)} aria-label={t('common.retry')}><RotateCcw /></button>}
                      <button type="button" className="fx-shot-x" onClick={() => remove(s)} aria-label={t('fx.removePhoto')}><X /></button>
                    </div>
                  ))}
                </div>
                <div className="fx-count">{t('fx.photosCount', { n: shots.length })}</div>
                <div className="fx-quick">
                  <Button variant="primary" size="xl" icon={<Camera />} disabled={shots.length >= MAX} onClick={() => cam.current?.click()}>{t('fx.takePhoto')}</Button>
                  <Button variant="white" size="xl" icon={<ImagePlus />} disabled={shots.length >= MAX} onClick={() => gal.current?.click()}>{t('fx.fromGallery')}</Button>
                </div>
              </>
            )}
            {step === 2 && (
              <>
                <div>
                  <h2 className="fx-h">{t('pc.travel')}</h2>
                  <p className="fx-lead">{t('fx.travelText', { max: fmtMoney(max) })}</p>
                </div>
                <div className="fx-stepper">
                  <button type="button" onClick={() => setTravel(Math.max(0, tv - stepT))} disabled={tv <= 0} aria-label={t('fx.less')}><Minus /></button>
                  <output aria-live="polite">{fmtMoney(tv)}</output>
                  <button type="button" onClick={() => setTravel(Math.min(max, tv + stepT))} disabled={tv >= max} aria-label={t('fx.more')}><Plus /></button>
                </div>
                <input type="range" className="fx-range" min={0} max={max} step={stepT} value={tv} onChange={(e) => setTravel(Number(e.target.value))} aria-label={t('pc.travel')} />
                <div className="fx-tripline">
                  <PackageSearch aria-hidden />
                  <Switch checked={x.materials_trip} disabled={busy === 'trip'} onChange={trip} label={<span><span className="strong">{t('fx.trip')}</span><br /><span className="xs muted">{t('fx.tripSub', { fee: fmtMoney(src?.trip_fee ?? 70), min: src?.trip_min ?? 70 })}</span></span>} />
                </div>
                {b && <PriceRows b={b} big />}
              </>
            )}
            {step === 3 && (
              <>
                <div className="fx-topay">
                  <span>{t('fx.toPay')}</span>
                  <strong>{b ? fmtMoney(b.total) : '…'}</strong>
                </div>
                <div>
                  <h2 className="fx-h" style={{ fontSize: 20 }}>{t('rp.method')}</h2>
                  <div className="fx-methods mt-8">
                    {([['cash', Banknote, t('rp.cash')], ['card', CreditCard, t('rp.card')]] as const).map(([id, Icon, label]) => (
                      <button key={id} type="button" className={`fx-method${method === id ? ' on' : ''}`} aria-pressed={method === id} onClick={() => { setMethod(id); buzz(20) }}>
                        <Icon /><span>{label}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <Textarea label={<>{t('rp.note')} <span className="faint">({t('common.optional')})</span></>} placeholder={t('rp.notePh')} value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
                <div className="field">
                  <label>{t('fx.receiptOpt')}</label>
                  <input ref={rec} type="file" accept="image/*" capture="environment" hidden onChange={async (e) => {
                    const f = e.target.files?.[0]; e.target.value = ''
                    if (!f || !isImage(f)) return
                    try { const blob = await compressImage(f, 1600, 0.8); setReceipt({ blob, url: URL.createObjectURL(blob) }) } catch { toast.err(t('err.file_type')) }
                  }} />
                  <div className="row" style={{ gap: 12 }}>
                    {receipt && <span className="thumb" style={{ width: 64, height: 64 }}><img src={receipt.url} alt="" /></span>}
                    <Button variant="soft" size="lg" icon={<Camera />} onClick={() => rec.current?.click()}>{receipt ? t('rp.receiptChange') : t('rp.receiptAdd')}</Button>
                    {receipt && <button type="button" className="icon-btn plain" aria-label={t('common.delete')} onClick={() => setReceipt(null)}><X /></button>}
                  </div>
                </div>
              </>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
      <footer className="fx-foot">
        <div className="fx-foot-row">
          <Button variant="white" className="fx-back" icon={<ArrowLeft />} loading={busy === 'undo'} onClick={back} aria-label={step === 1 ? t('fx.backToWork') : t('common.back')}>
            {step === 1 ? t('fx.backToWork') : t('common.back')}
          </Button>
          {step < 3
            ? <Button variant="primary" className="fx-go grow" disabled={step === 1 && (!ready.length || uploading)} loading={step === 1 && uploading} onClick={next}>{t('fx.next')}</Button>
            : <Button variant="primary" className="fx-go grow" disabled={!method || !ready.length} loading={busy === 'submit'} onClick={submit}>{t('fx.submit')}</Button>}
        </div>
      </footer>
    </>
  )
}
