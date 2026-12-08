import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import type { Lang, Profile, Role } from './types'

type AuthState = {
  ready: boolean
  session: Session | null
  profile: Profile | null
  role: Role | null
  isAdmin: boolean
  /** "Główny administrator" (profiles.is_owner) */
  isOwner: boolean
  isStaff: boolean
  isMaster: boolean
  lang: Lang
  /** message key to show on the login page (deactivated, no profile) */
  notice: 'auth.deactivated' | 'auth.noProfile' | null
  recovery: boolean
  refreshProfile: () => Promise<void>
  setLangLocal: (l: Lang) => void
  signOut: () => Promise<void>
  clearNotice: () => void
  endRecovery: () => void
}

const Ctx = createContext<AuthState | null>(null)

const guessLang = (): Lang => {
  const saved = localStorage.getItem('mk-lang') as Lang | null
  if (saved && ['pl', 'en', 'ru'].includes(saved)) return saved
  const n = navigator.language.slice(0, 2)
  return n === 'ru' || n === 'uk' || n === 'be' ? 'ru' : n === 'en' ? 'en' : 'pl'
}
export const initialLang = guessLang

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [notice, setNotice] = useState<AuthState['notice']>(null)
  const [recovery, setRecovery] = useState(
    () => /type=(recovery|invite)/.test(location.hash) || location.pathname.startsWith('/set-password'),
  )
  const uidRef = useRef<string | null>(null)
  const [guestLang, setGuestLang] = useState<Lang>(guessLang)

  const loadProfile = useCallback(async (uid: string) => {
    const { data, error } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle()
    if (error && !data) {
      // network problem: keep the session, try again later
      return 'error' as const
    }
    if (!data) {
      setNotice('auth.noProfile'); setProfile(null)
      await supabase.auth.signOut()
      return 'none' as const
    }
    if (!data.is_active) {
      setNotice('auth.deactivated'); setProfile(null)
      await supabase.auth.signOut()
      return 'inactive' as const
    }
    localStorage.setItem('mk-lang', data.lang)
    setProfile(data as Profile)
    return 'ok' as const
  }, [])

  useEffect(() => {
    let alive = true
    supabase.auth.getSession().then(async ({ data }) => {
      if (!alive) return
      setSession(data.session)
      if (data.session) { uidRef.current = data.session.user.id; await loadProfile(data.session.user.id) }
      if (alive) setReady(true)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
      setSession(s)
      const uid = s?.user.id ?? null
      if (uid && uid !== uidRef.current) {
        uidRef.current = uid
        // defer: never await supabase calls inside the auth callback
        setTimeout(() => { loadProfile(uid).finally(() => setReady(true)) }, 0)
      }
      if (!uid) { uidRef.current = null; setProfile(null) }
    })
    return () => { alive = false; sub.subscription.unsubscribe() }
  }, [loadProfile])

  const refreshProfile = useCallback(async () => { if (uidRef.current) await loadProfile(uidRef.current) }, [loadProfile])
  const signOut = useCallback(async () => {
    await supabase.auth.signOut()
    uidRef.current = null
    setProfile(null)
  }, [])
  const setLangLocal = useCallback((l: Lang) => {
    localStorage.setItem('mk-lang', l)
    setGuestLang(l)
    setProfile((p) => (p ? { ...p, lang: l } : p))
  }, [])

  const value = useMemo<AuthState>(() => {
    const role = profile?.role ?? null
    return {
      ready, session, profile, role,
      isAdmin: role === 'admin', isOwner: role === 'admin' && !!profile?.is_owner, isStaff: role === 'admin' || role === 'manager', isMaster: role === 'master', lang: profile?.lang ?? guestLang,
      notice, recovery, refreshProfile, setLangLocal, signOut,
      clearNotice: () => setNotice(null),
      endRecovery: () => setRecovery(false),
    }
  }, [ready, session, profile, notice, recovery, refreshProfile, setLangLocal, signOut, guestLang])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAuth() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useAuth outside provider')
  return v
}
