import { AnimatePresence, motion } from 'motion/react'
import { useLive } from '../lib/realtime'
import { useT } from '../lib/i18n'

/** subtle connection indicator: "Na żywo" / "Łączenie…" / "Offline" */
export function ConnPill({ compact }: { compact?: boolean }) {
  const { conn } = useLive()
  const { t } = useT()
  const label = conn === 'live' ? t('live.online') : conn === 'offline' ? t('live.offline') : t('live.reconnecting')
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.span key={conn} className={`conn-pill${conn === 'live' ? '' : ' warn'}`} title={label} aria-live="polite"
        initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} transition={{ duration: 0.18 }}
        style={compact && conn === 'live' ? { padding: '0 9px' } : undefined}>
        <span className="live-dot" />
        {(!compact || conn !== 'live') && label}
        {compact && conn === 'live' && <span className="sr-only">{label}</span>}
      </motion.span>
    </AnimatePresence>
  )
}
