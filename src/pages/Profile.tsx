import { useQueryClient } from '@tanstack/react-query'
import { Camera, Download, KeyRound, LogOut, Smartphone } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useAuth } from '../lib/auth'
import { LANGS, useT } from '../lib/i18n'
import { supabase } from '../lib/supabase'
import { errKey } from '../lib/errors'
import { usePeople } from '../lib/queries'
import { useIsMobile } from '../lib/hooks'
import { Button } from '../ui/Button'
import { Input, Textarea } from '../ui/Field'
import { Avatar, PillTabs } from '../ui/misc'
import { useToast } from '../ui/Toast'
import { useAvatarUpload } from '../ui/AvatarCropper'
import { NotifyToggle, SoundToggle } from '../shell/StaffShell'
import { changeLang } from '../shell/UserMenu'
import { PwMeter } from './SetPassword'
import type { Lang } from '../lib/types'

type BIP = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
let deferred: BIP | null = null
if (typeof window !== 'undefined') window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as BIP })

export default function Profile() {
  const { t, lang } = useT()
  const { profile, isMaster, isStaff, refreshProfile, setLangLocal, signOut } = useAuth()
  const mobile = useIsMobile()
  const qc = useQueryClient()
  const toast = useToast()
  const people = usePeople()
  const me = profile ? people.data?.masterById.get(profile.id) : undefined
  const [f, setF] = useState({ full_name: profile?.full_name ?? '', phone: profile?.phone ?? '' })
  const [bio, setBio] = useState<Record<Lang, string>>({ pl: '', en: '', ru: '' })
  const [bioLang, setBioLang] = useState<Lang>('pl')
  const [busy, setBusy] = useState(false)
  useEffect(() => { setF({ full_name: profile?.full_name ?? '', phone: profile?.phone ?? '' }) }, [profile?.full_name, profile?.phone])
  useEffect(() => { if (me) setBio({ pl: me.bio.pl ?? '', en: me.bio.en ?? '', ru: me.bio.ru ?? '' }) }, [me?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const avatar = useAvatarUpload(async () => { await refreshProfile(); qc.invalidateQueries({ queryKey: ['people'] }); qc.invalidateQueries({ queryKey: ['masterState'] }); toast.ok(t('pf.photoSaved')) })

  const dirty = f.full_name.trim() !== (profile?.full_name ?? '') || f.phone.trim() !== (profile?.phone ?? '') || (isMaster && me && (['pl', 'en', 'ru'] as Lang[]).some((l) => bio[l] !== (me.bio[l] ?? '')))
  const save = async () => {
    if (f.full_name.trim().length < 2) { toast.err(t('err.validation')); return }
    setBusy(true)
    const { error } = await supabase.rpc('master_update_profile', {
      p_full_name: f.full_name.trim(), p_phone: f.phone.trim(), p_avatar: null,
      p_bio: isMaster ? Object.fromEntries(Object.entries(bio).filter(([, v]) => v.trim()).map(([k, v]) => [k, v.trim()])) : null, p_lang: null,
    })
    setBusy(false)
    if (error) { toast.err(t(errKey(error))); return }
    await refreshProfile(); qc.invalidateQueries({ queryKey: ['people'] })
    toast.ok(t('common.changesSaved'))
  }
  if (!profile) return null
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent)
  const standalone = window.matchMedia('(display-mode: standalone)').matches

  return (
    <>
      {(!mobile || isMaster) && <div className="page-head"><div><h1 style={isMaster ? { fontSize: 30 } : undefined}>{t('pf.title')}</h1><p className="sub">{profile.email} · {t(`role.${profile.role}`)}</p></div></div>}
      <div className="two-col">
        <section className="card col gap-16">
          <div className="row" style={{ gap: 18 }}>
            <Avatar size="xl" name={profile.full_name} url={profile.avatar_url} />
            <div className="col gap-6">
              <span className="strong">{t('pf.photo')}</span>
              <Button variant="soft" icon={<Camera />} loading={avatar.busy} onClick={avatar.pick}>{t('pf.photoChange')}</Button>
            </div>
          </div>
          <Input label={t('common.name')} value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} autoComplete="name" />
          <Input label={t('common.phone')} type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} autoComplete="tel" />
          {isMaster && me && (
            <div className="col gap-6">
              <div className="spread"><span className="field-label">{t('pf.bio')}</span>
                <PillTabs size="sm" sunk value={bioLang} onChange={setBioLang} items={(['pl', 'en', 'ru'] as Lang[]).map((l) => ({ id: l, label: l.toUpperCase() }))} /></div>
              <Textarea rows={4} value={bio[bioLang]} onChange={(e) => setBio({ ...bio, [bioLang]: e.target.value })} aria-label={t('pf.bio')} maxLength={800} />
            </div>
          )}
          <div className="row" style={{ justifyContent: 'flex-end' }}><Button variant="primary" size={isMaster ? 'lg' : 'md'} loading={busy} disabled={!dirty} onClick={save}>{t('common.save')}</Button></div>
        </section>
        <div className="col gap-16">
          <section className="card col gap-12">
            <h3 className="section-title">{t('common.lang')}</h3>
            <PillTabs value={lang} onChange={async (l) => { await changeLang(l, setLangLocal); toast.ok(t('pf.langSaved')) }} items={LANGS.map((l) => ({ id: l.id, label: l.label }))} />
          </section>
          <PasswordCard />
          <section className="card col gap-12">
            <h3 className="section-title"><Smartphone size={18} style={{ display: 'inline', verticalAlign: -3 }} /> {t('nav.install')}</h3>
            <NotifyToggle master={isMaster} />
            {isStaff && <SoundToggle />}
            {!standalone && (
              <>
                <p className="small muted">{t('pf.install')}</p>
                {ios ? <p className="small">{t('pf.installIos')}</p> : deferred && <div><Button variant="soft" icon={<Download />} onClick={async () => { await deferred?.prompt(); deferred = null }}>{t('nav.install')}</Button></div>}
              </>
            )}
          </section>
          {isMaster && <Button variant="white" size="lg" block icon={<LogOut />} onClick={() => signOut()}>{t('nav.logout')}</Button>}
        </div>
      </div>
      {avatar.ui}
    </>
  )
}

function PasswordCard() {
  const { t } = useT()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    if (pw.length < 8) { setErr(t('auth.tooShort')); return }
    if (pw !== pw2) { setErr(t('auth.mismatch')); return }
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password: pw })
    setBusy(false)
    if (error) { setErr(t(errKey(error))); return }
    toast.ok(t('auth.passwordChanged')); setOpen(false); setPw(''); setPw2(''); setErr(null)
  }
  return (
    <section className="card col gap-12">
      <h3 className="section-title">{t('pf.security')}</h3>
      {!open ? <div><Button variant="soft" icon={<KeyRound />} onClick={() => setOpen(true)}>{t('auth.changePassword')}</Button></div> : (
        <form className="col gap-12" onSubmit={(e) => { e.preventDefault(); submit() }}>
          <Input label={t('auth.newPassword')} type="password" autoComplete="new-password" value={pw} onChange={(e) => { setPw(e.target.value); setErr(null) }} autoFocus />
          <PwMeter pw={pw} />
          <Input label={t('auth.repeatPassword')} type="password" autoComplete="new-password" value={pw2} onChange={(e) => { setPw2(e.target.value); setErr(null) }} error={err} />
          <div className="row gap-6" style={{ justifyContent: 'flex-end' }}>
            <Button type="button" variant="soft" onClick={() => { setOpen(false); setErr(null) }}>{t('common.cancel')}</Button>
            <Button type="submit" variant="primary" loading={busy}>{t('auth.changePassword')}</Button>
          </div>
        </form>
      )}
    </section>
  )
}
