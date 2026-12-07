import { motion } from 'motion/react'
import type { ReactNode } from 'react'
import { useT } from '../lib/i18n'

export function AuthLayout({ children }: { children: ReactNode }) {
  const { t } = useT()
  return (
    <div className="auth">
      <motion.section className="auth-art" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4 }}>
        <img className="logo" src="/brand/Primary-White.svg" alt="Maksikon" />
        <motion.div className="diag" aria-hidden initial={{ x: 80, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ delay: 0.15, duration: 0.6, ease: [0.2, 0.8, 0.2, 1] }} />
        <div>
          <div className="big">{t('auth.tagline')}</div>
          <div className="lbl mt-16">NAPRAWY / MONTAŻ / SERWIS DOMOWY</div>
        </div>
      </motion.section>
      <section className="auth-form">
        <motion.div className="auth-box" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay: 0.05 }}>
          {children}
        </motion.div>
      </section>
    </div>
  )
}
