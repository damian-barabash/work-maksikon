import { motion } from 'motion/react'
import { Check, Clock, FileSignature, Globe, Phone, Plus, Search, Star } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useAuth } from '../lib/auth'
import { useT } from '../lib/i18n'
import { usePeople } from '../lib/queries'
import { useIsMobile } from '../lib/hooks'
import { Avatar, Empty, ErrorBox, PillTabs, SkRows } from '../ui/misc'
import { Button } from '../ui/Button'
import { UserCreateSheet } from './UserCreate'
import type { MasterFull } from '../lib/types'

type F = 'all' | 'verifying' | 'verified' | 'inactive'

export function verificationStep(m: MasterFull) {
  return [m.contract_status === 'approved', !!m.first_schedule_at, !!m.photo_at]
}

export default function Masters() {
  const { t } = useT()
  const { isAdmin } = useAuth()
  const mobile = useIsMobile()
  const people = usePeople()
  const [sp, setSp] = useSearchParams()
  const f = (sp.get('f') ?? 'all') as F
  const [q, setQ] = useState('')
  const [createOpen, setCreateOpen] = useState(false)

  const all = people.data?.masters ?? []
  const counts = useMemo(() => ({
    all: all.filter((m) => m.profile.is_active).length,
    verifying: all.filter((m) => m.profile.is_active && !m.verified_at).length,
    verified: all.filter((m) => m.profile.is_active && m.verified_at).length,
    inactive: all.filter((m) => !m.profile.is_active).length,
  }), [all])
  const list = all.filter((m) => {
    if (f === 'inactive' ? m.profile.is_active : !m.profile.is_active) return false
    if (f === 'verifying' && m.verified_at) return false
    if (f === 'verified' && !m.verified_at) return false
    const n = q.trim().toLowerCase()
    return !n || [m.profile.full_name, m.profile.email, m.profile.phone].filter(Boolean).join(' ').toLowerCase().includes(n)
  }).sort((a, b) => Number(b.contract_status === 'pending') - Number(a.contract_status === 'pending'))

  return (
    <>
      {!mobile && (
        <div className="page-head">
          <div><h1>{t('ms.title')}</h1><p className="sub">{t('ms.sub')}</p></div>
          <div className="actions">{isAdmin && <Button variant="primary" icon={<Plus />} onClick={() => setCreateOpen(true)}>{t('ms.add')}</Button>}</div>
        </div>
      )}
      <div className="filter-row">
        <PillTabs value={f} onChange={(v) => setSp(v === 'all' ? {} : { f: v }, { replace: true })}
          items={[
            { id: 'all', label: t('ms.filterAll') }, { id: 'verifying', label: t('ms.filterVerifying'), count: counts.verifying },
            { id: 'verified', label: t('ms.filterVerified') }, { id: 'inactive', label: t('ms.filterInactive') },
          ]} />
        <label className="input-group" style={{ flex: '1 1 220px', maxWidth: 360 }}>
          <Search /><input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('common.search')} aria-label={t('common.search')} />
        </label>
        {mobile && isAdmin && <Button variant="dark" icon={<Plus />} onClick={() => setCreateOpen(true)}>{t('ms.add')}</Button>}
      </div>

      {people.isError ? <ErrorBox error={people.error} onRetry={() => people.refetch()} /> : people.isLoading ? <div className="card"><SkRows n={4} h={90} /></div> : list.length === 0 ? (
        <div className="card"><Empty title={t('ms.empty')} text={isAdmin ? t('ms.emptyHint') : undefined} action={isAdmin ? <Button variant="dark" icon={<Plus />} onClick={() => setCreateOpen(true)}>{t('ms.add')}</Button> : undefined} /></div>
      ) : (
        <div className="m-grid">
          {list.map((m, i) => {
            const steps = verificationStep(m)
            return (
              <motion.div key={m.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 10) * 0.03 }}>
                <Link to={`/fachowcy/${m.id}`} className="m-card">
                  <div className="row" style={{ gap: 14 }}>
                    <Avatar size="lg" name={m.profile.full_name} url={m.profile.avatar_url} />
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="strong ellipsis" style={{ fontSize: 17 }}>{m.profile.full_name || m.profile.email}</div>
                      <div className="xs muted ellipsis">{m.trades.map((x) => t(`trade.${x}`)).join(' · ') || m.profile.email}</div>
                      <div className="row-wrap mt-8" style={{ gap: 6 }}>
                        {m.verified_at ? <span className="tag ok"><Check />{t('ms.verified')}</span> : <span className="tag">{t('ms.step', { n: steps.filter(Boolean).length })}</span>}
                        {m.contract_status === 'pending' && <span className="tag kobalt"><FileSignature />{t('ms.contract.pending')}</span>}
                        {m.contract_status === 'rejected' && <span className="tag danger">{t('ms.contract.rejected')}</span>}
                        {m.is_public && m.verified_at && <span className="tag dark"><Globe />{t('ms.published')}</span>}
                      </div>
                    </div>
                  </div>
                  {!m.verified_at && (
                    <div className="vsteps">
                      {[t('ms.stepContract'), t('ms.stepSchedule'), t('ms.stepPhoto')].map((label, n) => (
                        <div key={n} className={`vstep${steps[n] ? ' on' : n === 0 && m.contract_status === 'pending' ? ' wait' : ''}`}>
                          <span className="bar" /><span className="xs">{label}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="m-foot">
                    <span><Star size={14} />{m.rating_avg ? m.rating_avg.toFixed(1) : '—'}</span>
                    <span><Check size={14} />{m.jobs_done}</span>
                    {m.profile.phone && <span className="ellipsis"><Phone size={14} />{m.profile.phone}</span>}
                    {!m.profile.is_active && <span className="tag danger">{t('common.inactive')}</span>}
                    {m.contract_status === 'pending' && <span style={{ marginLeft: 'auto', color: 'var(--kobalt)' }}><Clock size={14} /></span>}
                  </div>
                </Link>
              </motion.div>
            )
          })}
        </div>
      )}
      <UserCreateSheet open={createOpen} onClose={() => setCreateOpen(false)} roles={['master']} />
    </>
  )
}
