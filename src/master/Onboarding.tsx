import { AnimatePresence, motion } from 'motion/react'
import { useQueryClient } from '@tanstack/react-query'
import { Camera, Check, Clock, Download, FileUp, LogOut, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { useAuth } from '../lib/auth'
import { useT } from '../lib/i18n'
import { supabase } from '../lib/supabase'
import { errKey } from '../lib/errors'
import { signedUrl } from '../lib/queries'
import { compressImage, isImage, isPdf, safeName } from '../lib/image'
import { todayW, weekStartOf } from '../lib/time'
import { Button } from '../ui/Button'
import { Avatar } from '../ui/misc'
import { useToast } from '../ui/Toast'
import { useAvatarUpload } from '../ui/AvatarCropper'
import { MasterScheduleForm } from './MySchedule'
import type { MasterState } from '../lib/types'

type StepState = 'done' | 'wait' | 'todo' | 'bad'

export function Onboarding({ state }: { state: MasterState }) {
  const { t } = useT()
  const { profile, signOut, refreshProfile } = useAuth()
  const qc = useQueryClient()
  const s1: StepState = state.contract_status === 'approved' ? 'done' : state.contract_status === 'pending' ? 'wait' : state.contract_status === 'rejected' ? 'bad' : 'todo'
  const s2: StepState = state.has_first_schedule ? 'done' : 'todo'
  const s3: StepState = state.has_photo ? 'done' : 'todo'
  const firstOpen = s1 === 'todo' || s1 === 'bad' ? 1 : s2 === 'todo' ? 2 : s3 === 'todo' ? 3 : 1
  const [open, setOpen] = useState<number>(firstOpen)
  const done = [s1, s2, s3].filter((x) => x === 'done').length
  const refresh = () => { qc.invalidateQueries({ queryKey: ['masterState'] }) }
  const avatar = useAvatarUpload(async () => { await refreshProfile(); refresh(); toastOk(); setOpen(s1 !== 'done' ? 1 : 2) })
  const toast = useToast()
  const toastOk = () => toast.ok(t('ob.s3done'))

  return (
    <div className="onb">
      <header className="m-head">
        <div className="m-logo"><img src="/brand/Monogram-Kobalt.svg" alt="" /></div>
        <div className="m-title">{t('ob.title')}</div>
        <button className="icon-btn" onClick={() => signOut()} aria-label={t('nav.logout')}><LogOut /></button>
      </header>
      <main className="onb-main">
        <div className="row" style={{ gap: 14 }}>
          <Avatar size="lg" name={profile?.full_name} url={profile?.avatar_url} />
          <div>
            <h1 style={{ fontSize: 28 }}>{t('mt.hello', { name: (profile?.full_name ?? '').split(' ')[0] })}</h1>
            <p className="muted">{t('ob.sub')}</p>
          </div>
        </div>
        <div className="onb-progress" aria-label={`${done}/3`}>
          {[s1, s2, s3].map((x, i) => <motion.span key={i} className={x === 'done' ? 'on' : x === 'wait' ? 'wait' : ''} layout />)}
        </div>
        {s1 === 'wait' && s2 === 'done' && s3 === 'done' && <div className="alert info"><Clock />{t('ob.waitApproval')}</div>}

        <Step n={1} title={t('ob.s1')} state={s1} open={open === 1} onToggle={() => setOpen(open === 1 ? 0 : 1)}>
          <ContractStep state={state} onSent={() => { refresh(); setOpen(s2 === 'todo' ? 2 : s3 === 'todo' ? 3 : 0) }} />
        </Step>
        <Step n={2} title={t('ob.s2')} state={s2} open={open === 2} onToggle={() => setOpen(open === 2 ? 0 : 2)}>
          <p className="muted" style={{ marginBottom: 14 }}>{t('ob.s2text')}</p>
          <MasterScheduleForm weekStart={weekStartOf(todayW())} onSaved={() => { refresh(); setOpen(s3 === 'todo' ? 3 : 0) }} />
        </Step>
        <Step n={3} title={t('ob.s3')} state={s3} open={open === 3} onToggle={() => setOpen(open === 3 ? 0 : 3)}>
          <div className="col gap-16" style={{ alignItems: 'flex-start' }}>
            <p className="muted">{t('ob.s3text')}</p>
            <div className="row" style={{ gap: 16 }}>
              <Avatar size="xl" name={profile?.full_name} url={profile?.avatar_url} />
              <Button variant={s3 === 'done' ? 'soft' : 'primary'} size="lg" icon={<Camera />} loading={avatar.busy} onClick={avatar.pick}>{s3 === 'done' ? t('pf.photoChange') : t('ob.choosePhoto')}</Button>
            </div>
          </div>
        </Step>
      </main>
      {avatar.ui}
    </div>
  )
}

function Step({ n, title, state, open, onToggle, children }: { n: number; title: string; state: StepState; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  const { t } = useT()
  const label = state === 'done' ? t('ob.stepDone') : state === 'wait' ? t('ob.stepWait') : state === 'bad' ? t('ms.contract.rejected') : t('ob.stepTodo')
  return (
    <section className={`onb-step ${state}${open ? ' open' : ''}`}>
      <button className="onb-step-h" onClick={onToggle} aria-expanded={open}>
        <span className="onb-n">
          <AnimatePresence mode="wait" initial={false}>
            <motion.span key={state} initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} style={{ display: 'grid' }}>
              {state === 'done' ? <Check size={18} /> : state === 'wait' ? <Clock size={18} /> : state === 'bad' ? <X size={18} /> : n}
            </motion.span>
          </AnimatePresence>
        </span>
        <span className="grow" style={{ textAlign: 'left' }}><span className="strong" style={{ fontSize: 18 }}>{title}</span><span className="xs muted" style={{ display: 'block' }}>{label}</span></span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }} style={{ overflow: 'hidden' }}>
            <div className="onb-step-b">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  )
}

function ContractStep({ state, onSent }: { state: MasterState; onSent: () => void }) {
  const { t } = useT()
  const toast = useToast()
  const { profile } = useAuth()
  const file = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [dl, setDl] = useState(false)

  const download = async () => {
    if (!state.contract_template_path) return
    setDl(true)
    const url = await signedUrl('contracts', state.contract_template_path, 600)
    setDl(false)
    if (url) window.open(url, '_blank', 'noopener'); else toast.err(t('err.generic'))
  }
  const upload = async (f?: File) => {
    if (!f || !profile) return
    if (!isPdf(f) && !isImage(f)) { toast.err(t('err.file_type')); return }
    if (f.size > 15 * 1024 * 1024 && isPdf(f)) { toast.err(t('err.file_too_big', { mb: 15 })); return }
    setBusy(true)
    try {
      let body: Blob = f, name = safeName(f.name), type = f.type || 'application/pdf'
      if (isImage(f)) { body = await compressImage(f, 2400, 0.85); name = name.replace(/\.\w+$/, '') + '.jpg'; type = 'image/jpeg' }
      const path = `signed/${profile.id}/${Date.now()}-${name}`
      const up = await supabase.storage.from('contracts').upload(path, body, { contentType: type })
      if (up.error) throw up.error
      const { error } = await supabase.rpc('submit_contract', { p_path: path })
      if (error) throw error
      toast.ok(t('ob.contractSent'))
      onSent()
    } catch (e) { toast.err(t(errKey(e))) } finally { setBusy(false) }
  }

  return (
    <div className="col gap-16">
      {state.contract_status === 'approved' && <div className="alert ok"><Check />{t('ob.approved')}</div>}
      {state.contract_status === 'pending' && <div className="alert info"><Clock /><div><div className="strong">{t('ob.pending')}</div><div className="small">{t('ob.pendingText')}</div></div></div>}
      {state.contract_status === 'rejected' && <div className="alert danger"><X /><div><div className="strong">{t('ob.rejected')}</div>{state.contract_reject_reason && <div className="small">{t('common.reason')}: {state.contract_reject_reason}</div>}</div></div>}
      {state.contract_status !== 'approved' && (
        <>
          {state.contract_status !== 'pending' && <p className="muted">{t('ob.s1text')}</p>}
          {state.contract_status !== 'pending' && (state.contract_template_path
            ? <Button variant="soft" size="lg" icon={<Download />} loading={dl} onClick={download}>{t('ob.downloadTemplate')}</Button>
            : <div className="alert warn">{t('ob.noTemplate')}</div>)}
          <input ref={file} type="file" accept="application/pdf,image/*" hidden onChange={(e) => { upload(e.target.files?.[0]); e.target.value = '' }} />
          <Button variant={state.contract_status === 'pending' ? 'soft' : 'primary'} size={state.contract_status === 'pending' ? 'lg' : 'xl'} block icon={<FileUp />} loading={busy} onClick={() => file.current?.click()}>
            {state.contract_status === 'rejected' ? t('ob.reupload') : state.contract_status === 'pending' ? t('ob.reupload') : t('ob.uploadSigned')}
          </Button>
          {state.contract_status !== 'pending' && <p className="xs muted">{t('ob.uploadHint')}</p>}
        </>
      )}
    </div>
  )
}
