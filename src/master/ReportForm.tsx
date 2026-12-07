import { AnimatePresence, motion } from 'motion/react'
import { Banknote, Camera, CreditCard, Info, Shuffle } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useT } from '../lib/i18n'
import { fmtMoney, parseAmount } from '../lib/format'
import { supabase } from '../lib/supabase'
import { errKey } from '../lib/errors'
import { compressImage, isImage } from '../lib/image'
import { signedUrl } from '../lib/queries'
import { Button } from '../ui/Button'
import { Field, Textarea } from '../ui/Field'
import { SuccessCheck } from '../ui/misc'
import { useToast } from '../ui/Toast'
import type { JobReport, Ticket } from '../lib/types'

type Method = 'cash' | 'card' | 'mixed'

/** amount input with "zł" suffix, comma or dot decimals */
export function MoneyInput({ id, value, onChange, label, hint, error, big, autoFocus }: { id: string; value: string; onChange: (v: string) => void; label: string; hint?: React.ReactNode; error?: string | null; big?: boolean; autoFocus?: boolean }) {
  return (
    <Field label={label} hint={hint} error={error} id={id}>
      <div className="input-group">
        <input id={id} className={`input${big ? ' input-big' : ''}`} inputMode="decimal" autoComplete="off" value={value} autoFocus={autoFocus}
          onChange={(e) => onChange(e.target.value.replace(/[^\d,.\s]/g, ''))} onFocus={(e) => e.currentTarget.select()} aria-invalid={!!error || undefined} placeholder="0" />
        <span className="suffix">zł</span>
      </div>
    </Field>
  )
}

export const reportEvents = new EventTarget()

/** confirmation after the master submits a report (rendered by the master shell) */
export function ReportSuccess({ done, onClose }: { done: JobReport; onClose: () => void }) {
  const { t } = useT()
  const net = Number(done.master_share) - Number(done.cash_amount)
  return (
    <motion.div className="col" style={{ alignItems: 'center', textAlign: 'center', padding: '12px 0 4px', gap: 14 }} initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}>
      <SuccessCheck size={92} />
      <h2 style={{ fontSize: 28 }}>{t('rp.done')}</h2>
      <p className="muted">{t('rp.doneSub')}</p>
      <div className="split-box" style={{ width: '100%' }}>
        <SplitRow label={t('rp.yourShare')} value={fmtMoney(done.master_share)} strong />
        <SplitRow label={t('rp.companyShare', { pct: Number(done.commission_pct) })} value={fmtMoney(done.company_share)} />
        {Number(done.cash_amount) > 0 && <SplitRow label={t('rp.keepCash')} value={fmtMoney(done.cash_amount)} />}
        <div className={`split-net ${net < 0 ? 'neg' : 'pos'}`}>
          <span>{net < 0 ? t('rp.oweCompany') : t('rp.companyPays')}</span>
          <strong>{fmtMoney(Math.abs(net))}</strong>
        </div>
      </div>
      <Button variant="dark" size="lg" block onClick={onClose}>{t('common.close')}</Button>
    </motion.div>
  )
}

/** Settlement form — used by the master ("Zakończ i rozlicz") and by the admin (correction). */
export function ReportForm({ ticket, pct, existing, mode, onDone, onCancel }: {
  ticket: Ticket; pct: number; existing?: JobReport | null; mode: 'master' | 'admin'; onDone: (r: JobReport) => void; onCancel?: () => void
}) {
  const { t } = useT()
  const toast = useToast()
  const qc = useQueryClient()
  const initMethod: Method = existing ? (existing.cash_amount > 0 && existing.card_amount > 0 ? 'mixed' : existing.card_amount > 0 ? 'card' : 'cash') : 'cash'
  const [method, setMethod] = useState<Method>(initMethod)
  const [total, setTotal] = useState(existing ? String(existing.total).replace('.', ',') : ticket.agreed_price ? String(ticket.agreed_price).replace('.', ',') : '')
  const [cashPart, setCashPart] = useState(existing && initMethod === 'mixed' ? String(existing.cash_amount).replace('.', ',') : '')
  const [materials, setMaterials] = useState(existing && existing.materials_amount ? String(existing.materials_amount).replace('.', ',') : '')
  const [note, setNote] = useState(existing?.note ?? '')
  const [receipt, setReceipt] = useState<Blob | null>(null)
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const fileRef = useRef<HTMLInputElement>(null)

  const nTotal = parseAmount(total || '0')
  const nCashPart = parseAmount(cashPart || '0')
  const nMat = parseAmount(materials || '0')
  const cash = method === 'cash' ? nTotal : method === 'card' ? 0 : Math.min(nCashPart, nTotal)
  const card = method === 'card' ? nTotal : method === 'cash' ? 0 : Math.max(0, nTotal - Math.min(nCashPart, nTotal))
  const split = useMemo(() => {
    if (!Number.isFinite(nTotal) || nTotal <= 0) return null
    const base = Math.max(0, nTotal - (Number.isFinite(nMat) ? nMat : 0))
    const company = Math.round(base * pct) / 100
    const mine = nTotal - company
    const net = mine - cash // >0 company pays master, <0 master hands over
    return { company, mine, net }
  }, [nTotal, nMat, pct, cash])

  const pickReceipt = async (f: File | undefined) => {
    if (!f) return
    if (!isImage(f)) { toast.err(t('err.file_type')); return }
    try {
      const b = await compressImage(f, 2000, 0.8)
      setReceipt(b)
      setReceiptPreview(URL.createObjectURL(b))
      setErrors((e) => ({ ...e, receipt: '' }))
    } catch { toast.err(t('err.file_type')) }
  }

  const submit = async () => {
    const e: Record<string, string> = {}
    if (!Number.isFinite(nTotal) || nTotal <= 0) e.total = t('err.amount_required')
    if (method === 'mixed' && (!Number.isFinite(nCashPart) || nCashPart <= 0 || nCashPart >= nTotal)) e.cashPart = t('err.validation')
    if (!Number.isFinite(nMat) || nMat < 0) e.materials = t('err.validation')
    else if (nMat > nTotal) e.materials = t('err.materials_too_high')
    if (mode === 'master' && nMat > 0 && !receipt && !existing?.receipt_path) e.receipt = t('rp.receiptNeeded')
    setErrors(e)
    if (Object.values(e).some(Boolean)) return
    setBusy(true)
    try {
      let path: string | null = null
      if (receipt) {
        const owner = ticket.master_id!
        path = `${owner}/${ticket.id}-${Date.now()}.jpg`
        const up = await supabase.storage.from('receipts').upload(path, receipt, { contentType: 'image/jpeg', upsert: false })
        if (up.error) throw up.error
      }
      const { data, error } = await supabase.rpc('submit_report', {
        p_ticket: ticket.id, p_cash: round2(cash), p_card: round2(card), p_materials: round2(nMat || 0), p_note: note.trim() || null, p_receipt: path,
      })
      if (error) throw error
      const r = data as JobReport
      qc.invalidateQueries({ queryKey: ['report', ticket.id] })
      qc.invalidateQueries({ queryKey: ['reports'] })
      qc.invalidateQueries({ queryKey: ['balances'] })
      qc.invalidateQueries({ queryKey: ['myTickets'] })
      qc.invalidateQueries({ queryKey: ['tickets'] })
      qc.invalidateQueries({ queryKey: ['ticket', ticket.id] })
      if (mode === 'master') {
        try { navigator.vibrate?.(60) } catch { /* noop */ }
        // the job card unmounts once the ticket is done → the confirmation lives in the master shell
        reportEvents.dispatchEvent(new CustomEvent('done', { detail: r }))
        onDone(r)
      } else { toast.ok(t('common.saved')); onDone(r) }
    } catch (err) {
      toast.err(t(errKey(err)))
    } finally { setBusy(false) }
  }


  return (
    <div className="col gap-16">
      {mode === 'admin' && existing && <div className="alert info"><Info />{t('rp.adminNote')}</div>}
      <MoneyInput id="rp-total" big label={t('rp.received')} value={total} onChange={setTotal} error={errors.total} autoFocus={mode === 'master' && !total} />
      <Field label={t('rp.method')}>
        <div className="method-grid">
          {([['cash', Banknote, t('rp.cash')], ['card', CreditCard, t('rp.card')], ['mixed', Shuffle, t('rp.mixedShort')]] as const).map(([id, Icon, label]) => (
            <motion.button key={id} type="button" className={`method${method === id ? ' on' : ''}`} onClick={() => setMethod(id)} whileTap={{ scale: 0.96 }} aria-pressed={method === id}>
              <Icon /><span>{label}</span>
            </motion.button>
          ))}
        </div>
      </Field>
      <AnimatePresence initial={false}>
        {method === 'mixed' && (
          <motion.div key="mixed" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} style={{ overflow: 'hidden' }}>
            <div className="grid-2">
              <MoneyInput id="rp-cash" label={t('rp.cashPart')} value={cashPart} onChange={setCashPart} error={errors.cashPart} />
              <Field label={t('rp.cardPart')}><div className="input" style={{ display: 'flex', alignItems: 'center', background: 'var(--sunk)' }}>{fmtMoney(card)}</div></Field>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <MoneyInput id="rp-mat" label={t('rp.materials')} value={materials} onChange={setMaterials} error={errors.materials} hint={t('rp.materialsHint')} />
      <Field label={t('rp.receipt')} error={errors.receipt}>
        <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => pickReceipt(e.target.files?.[0])} />
        <div className="row" style={{ gap: 12 }}>
          {(receiptPreview || existing?.receipt_path) && <ReceiptThumb src={receiptPreview} path={!receiptPreview ? existing?.receipt_path : null} />}
          <Button variant="soft" icon={<Camera />} onClick={() => fileRef.current?.click()}>{receiptPreview || existing?.receipt_path ? t('rp.receiptChange') : t('rp.receiptAdd')}</Button>
        </div>
      </Field>
      <Textarea label={t('rp.note')} placeholder={t('rp.notePh')} value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
      <AnimatePresence>
        {split && (
          <motion.div className="split-box" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <div className="split-title">{t('rp.preview')}</div>
            <SplitRow label={t('rp.yourShare')} value={fmtMoney(split.mine)} strong />
            <SplitRow label={t('rp.companyShare', { pct })} value={fmtMoney(split.company)} />
            {cash > 0 && <SplitRow label={t('rp.keepCash')} value={fmtMoney(cash)} />}
            <motion.div layout className={`split-net ${split.net < 0 ? 'neg' : 'pos'}`}>
              <span>{split.net < 0 ? t('rp.oweCompany') : t('rp.companyPays')}</span>
              <strong>{fmtMoney(Math.abs(split.net))}</strong>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      <div className="row" style={{ gap: 10 }}>
        {onCancel && <Button variant="soft" size="lg" onClick={onCancel}>{t('common.cancel')}</Button>}
        <Button variant="primary" size="lg" block loading={busy} onClick={submit}>{mode === 'master' ? t('rp.submit') : t('common.save')}</Button>
      </div>
    </div>
  )
}

const round2 = (n: number) => Math.round((n || 0) * 100) / 100

function SplitRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return <div className="split-row"><span>{label}</span><span className={strong ? 'strong' : ''}>{value}</span></div>
}

export function ReceiptThumb({ src, path }: { src?: string | null; path?: string | null }) {
  const [signed, setSigned] = useState<string | null>(null)
  useEffect(() => { if (path) signedUrl('receipts', path).then(setSigned) }, [path])
  const url = src ?? signed
  if (!url) return <span className="thumb sk" style={{ width: 64, height: 64 }} />
  return <a className="thumb" style={{ width: 64, height: 64 }} href={url} target="_blank" rel="noreferrer"><img src={url} alt="" /></a>
}
