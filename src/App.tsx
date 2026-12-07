import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MotionConfig } from 'motion/react'
import { lazy, Suspense, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router'
import { AuthProvider, useAuth } from './lib/auth'
import { I18nProvider } from './lib/i18n'
import { RealtimeProvider } from './lib/realtime'
import { ToastProvider } from './ui/Toast'
import { ConfirmProvider } from './ui/Confirm'
import { StripeLoader } from './ui/misc'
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
  if (!ready) return <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center' }}><StripeLoader /></div>
  if (!session || !profile) return <Login />

  const lazyPage = (el: ReactNode) => <Suspense fallback={<StripeLoader />}>{el}</Suspense>

  if (role === 'master') return <RealtimeProvider>{lazyPage(<MasterApp />)}</RealtimeProvider>

  const admin = role === 'admin'
  return (
    <RealtimeProvider>
      <StaffShell>
        <Suspense fallback={<StripeLoader />}>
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
