import { Check, ChevronDown, Languages, LogOut, UserRound } from 'lucide-react'
import { useNavigate } from 'react-router'
import { useAuth } from '../lib/auth'
import { LANGS, useT } from '../lib/i18n'
import { supabase } from '../lib/supabase'
import { Avatar } from '../ui/misc'
import { Menu } from '../ui/Menu'
import { useToast } from '../ui/Toast'
import type { Lang } from '../lib/types'

export async function changeLang(l: Lang, setLangLocal: (l: Lang) => void) {
  setLangLocal(l)
  await supabase.rpc('master_update_profile', { p_full_name: null, p_phone: null, p_avatar: null, p_bio: null, p_lang: l })
}

export function UserMenu({ compact }: { compact?: boolean }) {
  const { profile, signOut, setLangLocal } = useAuth()
  const { t, lang } = useT()
  const nav = useNavigate()
  const toast = useToast()
  if (!profile) return null
  return (
    <Menu width={260} trigger={({ toggle, open }) => (
      compact
        ? <button className="icon-btn plain" style={{ width: 44, height: 44, padding: 0 }} onClick={toggle} aria-expanded={open} aria-label={t('nav.menu')}><Avatar name={profile.full_name} url={profile.avatar_url} /></button>
        : <button className="user-chip" onClick={toggle} aria-expanded={open} aria-haspopup="menu">
            <Avatar name={profile.full_name} url={profile.avatar_url} />
            <span className="u-text"><div className="u-name ellipsis">{profile.full_name || profile.email}</div><div className="u-role">{t(`role.${profile.role}`)}</div></span>
            <ChevronDown />
          </button>
    )}>
      {(close) => (
        <>
          <div className="menu-label">{profile.email}</div>
          <button className="menu-item" role="menuitem" onClick={() => { close(); nav('/profil') }}><UserRound />{t('nav.profile')}</button>
          <div className="menu-sep" />
          <div className="menu-label row gap-6"><Languages size={14} />{t('common.lang')}</div>
          {LANGS.map((l) => (
            <button key={l.id} className="menu-item" role="menuitemradio" aria-checked={lang === l.id}
              onClick={async () => { close(); if (l.id !== lang) { await changeLang(l.id, setLangLocal); toast.ok(t('pf.langSaved')) } }}>
              <span style={{ width: 18 }}>{lang === l.id && <Check />}</span>{l.label}
            </button>
          ))}
          <div className="menu-sep" />
          <button className="menu-item danger" role="menuitem" onClick={() => { close(); signOut() }}><LogOut />{t('nav.logout')}</button>
        </>
      )}
    </Menu>
  )
}
