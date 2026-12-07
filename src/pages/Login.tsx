import { useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import { Eye, EyeOff, MailCheck } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../lib/auth'
import { useT } from '../lib/i18n'
import { callFn, supabase } from '../lib/supabase'
import { errKey } from '../lib/errors'
import { Button } from '../ui/Button'
import { Input } from '../ui/Field'
import { AuthLayout } from './AuthLayout'
import { LANGS } from '../lib/i18n'
import type { Lang } from '../lib/types'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export function Login() {
  const { t, lang } = useT()
  const { notice, clearNotice, setLangLocal } = useAuth()
  const qc = useQueryClient()
  const [mode, setMode] = useState<'login' | 'forgot' | 'sent'>('login')
  const [email, setEmail] = useState(() => localStorage.getItem('mk-last-email') ?? '')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [shake, setShake] = useState(0)

  useEffect(() => { qc.clear() }, [qc])

  const login = async (e: FormEvent) => {
    e.preventDefault()
    setError(null); clearNotice()
    if (!EMAIL_RE.test(email.trim())) { setError(t('nt.emailInvalid')); setShake((s) => s + 1); return }
    if (!password) { setError(t('common.required')); setShake((s) => s + 1); return }
    setBusy(true)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password })
    setBusy(false)
    if (error) { setError(t(errKey(error))); setShake((s) => s + 1); return }
    localStorage.setItem('mk-last-email', email.trim().toLowerCase())
  }

  const recover = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!EMAIL_RE.test(email.trim())) { setError(t('nt.emailInvalid')); setShake((s) => s + 1); return }
    setBusy(true)
    try {
      await callFn('api', { action: 'recover', email: email.trim().toLowerCase(), lang })
      setMode('sent')
    } catch (err) {
      if ((err as Error).message === 'fn_unavailable') {
        // fallback while the Edge Function is not deployed: Supabase built-in recovery mail
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: `${location.origin}/set-password` })
        if (error && !/rate/i.test(error.message)) setError(t(errKey(error))); else setMode('sent')
      } else setError(t(errKey(err)))
    } finally { setBusy(false) }
  }

  return (
    <AuthLayout>
      <div className="spread">
        <div className="pills sunk sm" role="radiogroup" aria-label={t('common.lang')}>
          {LANGS.map((l) => (
            <button key={l.id} role="radio" aria-checked={lang === l.id} className="pill-tab" aria-selected={lang === l.id} onClick={() => setLangLocal(l.id as Lang)}>
              {lang === l.id && <motion.span layoutId="login-lang" className="ind" />}
              <span>{l.id.toUpperCase()}</span>
            </button>
          ))}
        </div>
      </div>
      <AnimatePresence mode="wait" initial={false}>
        {mode === 'login' && (
          <motion.form key="login" onSubmit={login} className="col gap-16" noValidate
            initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.22 }}>
            <div>
              <h1>{t('auth.title')}</h1>
              <p className="muted mt-8">{t('auth.subtitle')}</p>
            </div>
            <AnimatePresence>
              {notice && <motion.div className="alert warn" role="alert" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>{t(notice)}</motion.div>}
            </AnimatePresence>
            <Input label={t('auth.email')} type="email" autoComplete="username" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus={!email} />
            <div className="field">
              <label htmlFor="pw">{t('auth.password')}</label>
              <div className="input-group">
                <input id="pw" className="input" type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus={!!email} style={{ paddingRight: 52 }} />
                <button type="button" className="icon-btn plain sm" style={{ position: 'absolute', right: 6 }} onClick={() => setShow((s) => !s)} aria-label={show ? t('auth.hidePassword') : t('auth.showPassword')}>
                  {show ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>
            <AnimatePresence>
              {error && (
                <motion.div key={shake} className="alert danger" role="alert" initial={{ opacity: 0, x: 0 }} animate={{ opacity: 1, x: [0, -8, 8, -5, 5, 0] }} exit={{ opacity: 0 }} transition={{ duration: 0.4 }}>
                  {error}
                </motion.div>
              )}
            </AnimatePresence>
            <Button type="submit" variant="primary" size="lg" block loading={busy}>{t('auth.login')}</Button>
            <button type="button" className="btn btn-ghost" onClick={() => { setMode('forgot'); setError(null) }}>{t('auth.forgot')}</button>
          </motion.form>
        )}
        {mode === 'forgot' && (
          <motion.form key="forgot" onSubmit={recover} className="col gap-16" noValidate
            initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 16 }} transition={{ duration: 0.22 }}>
            <div>
              <h1>{t('auth.forgotTitle')}</h1>
              <p className="muted mt-8">{t('auth.forgotText')}</p>
            </div>
            <Input label={t('auth.email')} type="email" autoComplete="username" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
            {error && <motion.div key={shake} className="alert danger" role="alert" animate={{ x: [0, -8, 8, -5, 5, 0] }}>{error}</motion.div>}
            <Button type="submit" variant="primary" size="lg" block loading={busy}>{t('auth.sendLink')}</Button>
            <button type="button" className="btn btn-ghost" onClick={() => { setMode('login'); setError(null) }}>{t('common.back')}</button>
          </motion.form>
        )}
        {mode === 'sent' && (
          <motion.div key="sent" className="col gap-16" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}>
            <motion.div initial={{ scale: 0.5, rotate: -10 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 400, damping: 18 }}
              style={{ width: 64, height: 64, borderRadius: 22, background: 'var(--kobalt-50)', color: 'var(--kobalt)', display: 'grid', placeItems: 'center' }}>
              <MailCheck size={30} />
            </motion.div>
            <h1>{t('auth.forgotTitle')}</h1>
            <p className="muted" style={{ fontSize: 16 }}>{t('auth.linkSent', { email: email.trim() })}</p>
            <Button variant="dark" size="lg" block onClick={() => setMode('login')}>{t('auth.toLogin')}</Button>
          </motion.div>
        )}
      </AnimatePresence>
    </AuthLayout>
  )
}
