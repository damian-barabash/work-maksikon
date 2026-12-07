import { motion } from 'motion/react'
import type { ReactNode } from 'react'

export function AuthLayout({ children, foot }: { children: ReactNode; foot?: ReactNode }) {
  return (
    <div className="auth">
      <section className="auth-side">
        <img className="auth-logo" src="/brand/Primary-Grafit.svg" alt="Maksikon" />
        <div className="auth-center">
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }} style={{ width: 'min(420px, 100%)' }}>
            <div className="auth-card"><div className="auth-box">{children}</div></div>
            {foot && <div className="auth-foot">{foot}</div>}
          </motion.div>
        </div>
      </section>
      <div className="auth-photo" aria-hidden><img src="/img/login.webp" alt="" /></div>
    </div>
  )
}
