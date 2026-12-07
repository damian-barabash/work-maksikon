import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MotionConfig } from 'motion/react'
import { lazy as reactLazy, Suspense, type ComponentType, type ReactNode } from 'react'

// After a deploy old chunk names disappear: reload once to fetch the fresh build instead of a blank page
function lazy<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return reactLazy(() =>
    load()
      .then((m) => { sessionStorage.removeItem('mk-chunk-reload'); return m })
      .catch((e) => {
        if (!sessionStorage.getItem('mk-chunk-reload')) { sessionStorage.setItem('mk-chunk-reload', '1'); location.reload(); return new Promise<never>(() => {}) }
        throw e
      }),
  )
}
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router'
import { AuthProvider, useAuth } from './lib/auth'
import { I18nProvider } from './lib/i18n'
import { RealtimeProvider } from './lib/realtime'
import { ToastProvider } from './ui/Toast'
import { ConfirmProvider } from './ui/Confirm'
import { PageLoader } from './ui/misc'
import { StaffShell } from './shell/StaffShell'
import { Login } from './pages/Login'
import { SetPassword } from './pages/SetPassword'
import { NotFound } from './pages/NotFound'

const Dashboard = lazy(() => import('./pages/Dashboard'))
const Tickets = lazy(() => import('./pages/Tickets'))
const CalendarPage = lazy(() => import('./pages/Calendar'))
const Masters = lazy(() => import('./pages/Masters'))
const MasterDetail = lazy(() => import('./pages/MasterDetail'))
const Schedules = lazy(() => import('./pages/Schedules'))
const Recruitment = lazy(() => import('./pages/Recruitment'))
const Finance = lazy(() => import('./pages/Finance'))
const Prices = lazy(() => import('./pages/Prices'))
const SettingsPage = lazy(() => import('./pages/Settings'))
const Profile = lazy(() => import('./pages/Profile'))
const MasterApp = lazy(() => import('./master/MasterApp'))

const qc = new QueryClient({
  defaultOptions: {
    queries: { retry: (n, e) => n < 2 && !/PGRST|permission|row-level/.test(String((e as Error)?.message)), refetchOnWindowFocus: true, staleTime: 20_000 },
    mutations: { retry: 0 },
  },
})

function Gate() {
  const { ready, session, profile, recovery, role } = useAuth()
  const loc = useLocation()
  if (recovery || loc.pathname.startsWith('/set-password')) return <SetPassword />
  if (!ready) return <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center' }}><PageLoader /></div>
  if (!session || !profile) return <Login />

  const lazyPage = (el: ReactNode) => <Suspense fallback={<PageLoader />}>{el}</Suspense>

  if (role === 'master') return <RealtimeProvider>{lazyPage(<MasterApp />)}</RealtimeProvider>

  const admin = role === 'admin'
  return (
    <RealtimeProvider>
      <StaffShell>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/zlecenia" element={<Tickets />} />
            <Route path="/zlecenia/:id" element={<Tickets />} />
            <Route path="/kalendarz" element={<CalendarPage />} />
            <Route path="/fachowcy" element={<Masters />} />
            <Route path="/fachowcy/:id" element={<MasterDetail />} />
            <Route path="/grafiki" element={<Schedules />} />
            <Route path="/rekrutacja" element={<Recruitment />} />
            <Route path="/rekrutacja/:id" element={<Recruitment />} />
            <Route path="/finanse" element={admin ? <Finance /> : <Navigate to="/" replace />} />
            <Route path="/cennik" element={admin ? <Prices /> : <Navigate to="/" replace />} />
            <Route path="/ustawienia" element={admin ? <SettingsPage /> : <Navigate to="/" replace />} />
            <Route path="/profil" element={<Profile />} />
            <Route path="/login" element={<Navigate to="/" replace />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </StaffShell>
    </RealtimeProvider>
  )
}

function WithLang({ children }: { children: ReactNode }) {
  const { lang } = useAuth()
  if (document.documentElement.lang !== lang) document.documentElement.lang = lang
  return <I18nProvider lang={lang}>{children}</I18nProvider>
}

export function App() {
  return (
    <QueryClientProvider client={qc}>
      <MotionConfig reducedMotion="user">
        <BrowserRouter>
          <AuthProvider>
            <WithLang>
              <ToastProvider>
                <ConfirmProvider>
                  <Gate />
                </ConfirmProvider>
              </ToastProvider>
            </WithLang>
          </AuthProvider>
        </BrowserRouter>
      </MotionConfig>
    </QueryClientProvider>
  )
}
