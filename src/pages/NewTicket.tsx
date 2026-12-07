import { AnimatePresence, motion } from 'motion/react'
import { useQueryClient } from '@tanstack/react-query'
import { Copy, Flame } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { useT } from '../lib/i18n'
import { supabase } from '../lib/supabase'
import { errKey } from '../lib/errors'
import { useGeo } from '../lib/queries'
import { Button } from '../ui/Button'
import { Input, Select, Textarea, Field } from '../ui/Field'
import { Sheet } from '../ui/Sheet'
import { Chip, SuccessCheck, Switch } from '../ui/misc'
import { useToast } from '../ui/Toast'
import { TRADES, type Lang, type Trade } from '../lib/types'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const empty = { description: '', phone: '', email: '', client_name: '', city: '', district: '', address: '', postal_code: '', preferred_time: '', trade: '' as Trade | '', urgent: false, lang: 'pl' as Lang }

export function NewTicketSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useT()
  const geo = useGeo()
  const qc = useQueryClient()
  const toast = useToast()
  const nav = useNavigate()
  const [f, setF] = useState(empty)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<{ id: string; number: string; pin: string; email: string } | null>(null)
  useEffect(() => { if (open) { setDone(null); setErrors({}) } }, [open])
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => { setF((s) => ({ ...s, [k]: v })); setErrors((e) => ({ ...e, [k]: '' })) }
  const city = geo.data?.cities.find((c) => c.slug === f.city)
  const districts = useMemo(() => (geo.data?.districts ?? []).filter((d) => d.city_id === city?.id && d.is_active), [geo.data, city])

  const submit = async () => {
    const e: Record<string, string> = {}
    if (f.description.trim().length < 5) e.description = t('nt.descShort')
    if (f.phone.replace(/\D/g, '').length < 9) e.phone = t('nt.phoneInvalid')
    if (f.email.trim() && !EMAIL_RE.test(f.email.trim())) e.email = t('nt.emailInvalid')
    setErrors(e)
    if (Object.keys(e).length) return
    setBusy(true)
    const p = {
      description: f.description.trim(), phone: f.phone.trim(), email: f.email.trim().toLowerCase() || null, client_name: f.client_name.trim() || null,
      city: f.city || null, district: f.district || null, address: f.address.trim() || null, postal_code: f.postal_code.trim() || null,
      preferred_time: f.preferred_time.trim() || null, trade: f.trade || null, urgent: f.urgent, lang: f.lang, items: [], consent: true,
    }
    const { data, error } = await supabase.rpc('staff_create_ticket', { p })
    setBusy(false)
    if (error) { toast.err(t(errKey(error))); return }
    const r = data as { id: string; number: string; pin: string }
    qc.invalidateQueries({ queryKey: ['tickets'] })
    setDone({ ...r, email: p.email ?? '' })
    setF(empty)
  }

  const copy = async (s: string) => { try { await navigator.clipboard.writeText(s); toast.ok(t('common.copied')) } catch { /* denied */ } }

  return (
    <Sheet open={open} onClose={onClose} title={done ? t('nt.created') : t('nt.title')} wide
      footer={done ? (
        <>
          <Button variant="soft" onClick={() => setDone(null)}>{t('nt.another')}</Button>
          <Button variant="primary" onClick={() => { onClose(); nav(`/zlecenia/${done.id}`) }}>{t('nt.openTicket')}</Button>
        </>
      ) : (
        <>
          <Button variant="soft" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" loading={busy} onClick={submit}>{t('nt.create')}</Button>
        </>
      )}>
      <AnimatePresence mode="wait" initial={false}>
        {done ? (
          <motion.div key="done" className="col" style={{ alignItems: 'center', textAlign: 'center', gap: 14, padding: '8px 0' }} initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}>
            <SuccessCheck size={80} />
            <p className="muted" style={{ maxWidth: 440 }}>{t('nt.readToClient')}</p>
            <div className="pin-grid">
              <button className="pin-box" onClick={() => copy(done.number)}><span className="xs muted">{t('tk.number')}</span><span className="pin-v">{done.number}</span><Copy size={14} className="faint" /></button>
              <button className="pin-box" onClick={() => copy(done.pin)}><span className="xs muted">{t('nt.pin')}</span><span className="pin-v" style={{ letterSpacing: '0.18em' }}>{done.pin}</span><Copy size={14} className="faint" /></button>
            </div>
            <div className={`alert ${done.email ? 'ok' : 'warn'}`} style={{ textAlign: 'left' }}>{done.email ? t('nt.pinMailed', { email: done.email }) : t('nt.pinNotMailed')}</div>
          </motion.div>
        ) : (
          <motion.div key="form" className="col gap-16" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }}>
            <p className="muted small">{t('nt.sub')}</p>
            <Textarea label={t('nt.desc')} placeholder={t('nt.descPh')} value={f.description} onChange={(e) => set('description', e.target.value)} error={errors.description} rows={3} data-autofocus />
            <div className="grid-2">
              <Input label={t('common.phone')} type="tel" inputMode="tel" autoComplete="off" value={f.phone} onChange={(e) => set('phone', e.target.value)} error={errors.phone} placeholder="+48 …" />
              <Input label={t('nt.clientName')} value={f.client_name} onChange={(e) => set('client_name', e.target.value)} />
              <Input label={<>{t('common.email')} <span className="faint">({t('common.optional')})</span></>} type="email" inputMode="email" value={f.email} onChange={(e) => set('email', e.target.value)} error={errors.email} hint={t('nt.emailHint')} wrapClass="span-2" />
            </div>
            <Field label={t('nt.trade')}>
              <div className="row-wrap">
                {TRADES.map((tr) => <Chip key={tr} on={f.trade === tr} onClick={() => set('trade', f.trade === tr ? '' : tr)}>{t(`trade.${tr}`)}</Chip>)}
              </div>
            </Field>
            <div className="grid-2">
              <Select label={t('common.city')} value={f.city} onChange={(e) => { set('city', e.target.value); set('district', '') }}>
                <option value="">—</option>
                {geo.data?.cities.filter((c) => c.is_active).map((c) => <option key={c.id} value={c.slug}>{c.name}</option>)}
              </Select>
              <Select label={t('common.district')} value={f.district} onChange={(e) => set('district', e.target.value)} disabled={!districts.length}>
                <option value="">—</option>
                {districts.map((d) => <option key={d.id} value={d.slug}>{d.name}</option>)}
              </Select>
              <Input label={t('common.address')} value={f.address} onChange={(e) => set('address', e.target.value)} placeholder="ul. …" />
              <Input label={t('common.postal')} value={f.postal_code} onChange={(e) => set('postal_code', e.target.value)} placeholder="00-000" />
              <Input label={t('nt.preferred')} placeholder={t('nt.preferredPh')} value={f.preferred_time} onChange={(e) => set('preferred_time', e.target.value)} />
              <Select label={t('td.lang')} value={f.lang} onChange={(e) => set('lang', e.target.value as Lang)}>
                <option value="pl">Polski</option><option value="en">English</option><option value="ru">Русский</option>
              </Select>
            </div>
            <Switch checked={f.urgent} onChange={(v) => set('urgent', v)} label={<span className="row gap-6"><Flame size={16} style={{ color: f.urgent ? 'var(--danger)' : undefined }} />{t('td.urgentToggle')}</span>} />
          </motion.div>
        )}
      </AnimatePresence>
    </Sheet>
  )
}
