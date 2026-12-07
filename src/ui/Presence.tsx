import { AnimatePresence, motion } from 'motion/react'
import { useT } from '../lib/i18n'
import { isClientTyping } from '../lib/presence'
import { useNow } from '../lib/hooks'
import type { Ticket } from '../lib/types'
import { StatusBadge, TypingDots } from './misc'

/** status badge that turns into a live "client is typing" label */
export function LiveStatus({ ticket, pill }: { ticket: Ticket; pill?: boolean }) {
  const now = useNow(3000)
  const { t } = useT()
  const typing = isClientTyping(ticket, now)
  return (
    <AnimatePresence mode="wait" initial={false}>
      {typing ? (
        <motion.span key="typing" className="presence" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} title={t('live.typing')}>
          <TypingDots /><span>{t('live.typing')}</span>
        </motion.span>
      ) : (
        <motion.span key={'st-' + ticket.status} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          {ticket.status === 'new' && !pill
            ? <span className="status" style={{ ['--c' as string]: 'var(--st-new)' }}><span className="dot" />{t('live.received')}</span>
            : <StatusBadge status={ticket.status} pill={pill} />}
        </motion.span>
      )}
    </AnimatePresence>
  )
}
