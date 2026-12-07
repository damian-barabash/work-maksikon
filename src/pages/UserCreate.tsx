import { AnimatePresence, motion } from 'motion/react'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { useT } from '../lib/i18n'
import { callFn } from '../lib/supabase'
import { errKey } from '../lib/errors'
import { Button } from '../ui/Button'
import { Input, Select } from '../ui/Field'
import { Sheet } from '../ui/Sheet'
import { SuccessCheck } from '../ui/misc'
import { useToast } from '../ui/Toast'
import type { Lang, Role } from '../lib/types'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export type UserPrefill = { full_name?: string; email?: string; phone?: string; lang?: Lang; role?: Role }

/** Create an account via the `users` Edge Function (admin only). */
export function UserCreateSheet({ open, onClose, prefill, roles = ['master'], onCreated }: { open: boolean; onClose: () => void; prefill?: UserPrefill; roles?: Role[]; onCreated?: (id: string) => void }) {
  const { t } = useT()
  const qc = useQueryClient()
  const toast = useToast()
  const nav = useNavigate()
  const [f, setF] = useState({ full_name: '', email: '', phone: '', lang: 'pl' as Lang, role: roles[0] })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<{ id: string; email: string; role: Role } | null>(null)
  useEffect(() => {
    if (open) { setF({ full_name: prefill?.full_name ?? '', email: prefill?.email ?? '', phone: prefill?.phone ?? '', lang: prefill?.lang ?? 'pl', role: prefill?.role ?? roles[0] }); setErrors({}); setDone(null) }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async () => {
    const e: Record<string, string> = {}
    if (f.full_name.trim().length < 3) e.full_name = t('common.required')
    if (!EMAIL_RE.test(f.email.trim())) e.email = t('nt.emailInvalid')
    setErrors(e)
    if (Object.keys(e).length) return
    setBusy(true)
    try {
      const r = await callFn<{ ok: true; id: string }>('users', { action: 'create', email: f.email.trim().toLowerCase(), full_name: f.full_name.trim(), phone: f.phone.trim() || undefined, role: f.role, lang: f.lang })
      qc.invalidateQueries({ queryKey: ['people'] })
      setDone({ id: r.id, email: f.email.trim().toLowerCase(), role: f.role })
      onCreated?.(r.id)
    } catch (err) {
      const k = errKey(err)
      if (k === 'err.email_exists') setErrors({ email: t(k) }); else toast.err(t(k))
    } finally { setBusy(false) }
  }

  const title = roles.length === 1 && roles[0] === 'master' ? t('ms.createTitle') : t('st.userCreateTitle')
  return (
    <Sheet open={open} onClose={onClose} title={done ? t('ms.created') : title}
      footer={done ? (
        <>
          <Button variant="soft" onClick={onClose}>{t('common.close')}</Button>
          {done.role === 'master' && <Button variant="primary" onClick={() => { onClose(); nav(`/fachowcy/${done.id}`) }}>{t('common.open')}</Button>}
        </>
      ) : (
        <>
          <Button variant="soft" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" loading={busy} onClick={submit}>{t('common.add')}</Button>
        </>
      )}>
      <AnimatePresence mode="wait" initial={false}>
        {done ? (
          <motion.div key="d" className="col" style={{ alignItems: 'center', textAlign: 'center', gap: 12, padding: '8px 0' }} initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }}>
            <SuccessCheck size={76} />
            <p style={{ fontSize: 16 }}>{t('ms.createdSub', { email: done.email })}</p>
          </motion.div>
        ) : (
          <motion.div key="f" className="col gap-16" exit={{ opacity: 0, x: -20 }}>
            <p className="muted small">{roles.includes('master') && roles.length === 1 ? t('ms.createText') : t('st.userCreateText')}</p>
            <Input label={t('common.name')} value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} error={errors.full_name} data-autofocus autoComplete="off" />
            <Input label={t('common.email')} type="email" inputMode="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} error={errors.email} autoComplete="off" />
            <div className="grid-2">
              <Input label={t('common.phone')} type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
              <Select label={t('common.lang')} value={f.lang} onChange={(e) => setF({ ...f, lang: e.target.value as Lang })}>
                <option value="pl">Polski</option><option value="en">English</option><option value="ru">Русский</option>
              </Select>
            </div>
            {roles.length > 1 && (
              <Select label={t('common.role')} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>
                {roles.map((r) => <option key={r} value={r}>{t(`role.${r}`)}</option>)}
              </Select>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </Sheet>
  )
}
