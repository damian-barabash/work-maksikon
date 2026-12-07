import { AnimatePresence, motion } from 'motion/react'
import { Eye, EyeOff } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { useAuth } from '../lib/auth'
import { useT } from '../lib/i18n'
import { supabase } from '../lib/supabase'
import { errKey } from '../lib/errors'
import { Button } from '../ui/Button'
import { StripeLoader, SuccessCheck } from '../ui/misc'
import { AuthLayout } from './AuthLayout'

export function SetPassword() {
  const { t } = useT()
  const { session, endRecovery, refreshProfile } = useAuth()
  const nav = useNavigate()
  const [state, setState] = useState<'checking' | 'ready' | 'invalid' | 'done'>('checking')
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (state !== 'checking') return
    const hash = new URLSearchParams(location.hash.slice(1))
    const q = new URLSearchParams(location.search)
    if (hash.get('error') || q.get('error')) { setState('invalid'); return }
    if (session) { setState('ready'); return }
    // the client is still exchanging the token from the URL — wait a moment
    const code = q.get('code')
    if (code) {
      supabase.auth.exchangeCodeForSession(code).then(({ error }) => setState(error ? 'invalid' : 'ready'))
      return
    }
    const id = window.setTimeout(async () => {
      const { data } = await supabase.auth.getSession()
      setState(data.session ? 'ready' : 'invalid')
    }, 1800)
    return () => window.clearTimeout(id)
  }, [session, state])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (pw.length < 8) { setError(t('auth.tooShort')); return }
    if (pw !== pw2) { setError(t('auth.mismatch')); return }
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password: pw })
    setBusy(false)
    if (error) { setError(t(errKey(error))); return }
    setState('done')
    history.replaceState(null, '', '/')
    await refreshProfile()
    window.setTimeout(() => { endRecovery(); nav('/', { replace: true }) }, 1400)
  }

  return (
    <AuthLayout>
      <AnimatePresence mode="wait">
        {state === 'checking' && <motion.div key="c" exit={{ opacity: 0 }}><StripeLoader label={t('auth.checking')} /></motion.div>}
        {state === 'invalid' && (
          <motion.div key="i" className="col gap-16" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
            <h1>{t('auth.setTitle')}</h1>
            <div className="alert warn">{t('auth.linkInvalid')}</div>
            <Button variant="primary" size="lg" block onClick={() => { endRecovery(); history.replaceState(null, '', '/'); nav('/', { replace: true }) }}>{t('auth.toLogin')}</Button>
          </motion.div>
        )}
        {state === 'ready' && (
          <motion.form key="r" className="col gap-16" onSubmit={submit} noValidate initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <div>
              <h1>{t('auth.setTitle')}</h1>
              <p className="muted mt-8">{t('auth.setText')}</p>
              {session?.user.email && <p className="strong mt-8">{session.user.email}</p>}
            </div>
            <div className="field">
              <label htmlFor="np">{t('auth.newPassword')}</label>
              <div className="input-group">
                <input id="np" className="input" type={show ? 'text' : 'password'} autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus style={{ paddingRight: 52 }} />
                <button type="button" className="icon-btn plain sm" style={{ position: 'absolute', right: 6 }} onClick={() => setShow((s) => !s)} aria-label={show ? t('auth.hidePassword') : t('auth.showPassword')}>{show ? <EyeOff size={18} /> : <Eye size={18} />}</button>
              </div>
              <PwMeter pw={pw} />
            </div>
            <div className="field">
              <label htmlFor="np2">{t('auth.repeatPassword')}</label>
              <input id="np2" className="input" type={show ? 'text' : 'password'} autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
            </div>
            {error && <motion.div className="alert danger" role="alert" animate={{ x: [0, -8, 8, -4, 4, 0] }}>{error}</motion.div>}
            <Button type="submit" variant="primary" size="lg" block loading={busy}>{t('common.save')}</Button>
          </motion.form>
        )}
        {state === 'done' && (
          <motion.div key="d" className="col gap-16" style={{ alignItems: 'center', textAlign: 'center' }} initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}>
            <SuccessCheck size={88} />
            <h1>{t('auth.setDone')}</h1>
          </motion.div>
        )}
      </AnimatePresence>
    </AuthLayout>
  )
}

export function PwMeter({ pw }: { pw: string }) {
  const score = Math.min(4, (pw.length >= 8 ? 1 : 0) + (pw.length >= 12 ? 1 : 0) + (/[A-Z]/.test(pw) && /[a-z]/.test(pw) ? 1 : 0) + (/\d|[^\w]/.test(pw) ? 1 : 0))
  const colors = ['var(--line-2)', 'var(--danger)', 'var(--warn)', 'var(--kobalt)', 'var(--ok)']
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 4, marginTop: 4 }} aria-hidden>
      {[1, 2, 3, 4].map((i) => (
        <motion.div key={i} style={{ height: 4, borderRadius: 4 }} animate={{ backgroundColor: pw && score >= i ? colors[score] : 'var(--line)' }} />
      ))}
    </div>
  )
}
