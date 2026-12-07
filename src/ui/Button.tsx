import { motion, type HTMLMotionProps } from 'motion/react'
import { forwardRef, type ReactNode } from 'react'

type Variant = 'primary' | 'dark' | 'soft' | 'white' | 'ghost' | 'danger' | 'ok'
type Size = 'sm' | 'md' | 'lg' | 'xl'
export type ButtonProps = Omit<HTMLMotionProps<'button'>, 'children'> & {
  variant?: Variant; size?: Size; block?: boolean; loading?: boolean; icon?: ReactNode; children?: ReactNode
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'dark', size = 'md', block, loading, icon, children, className = '', disabled, type = 'button', ...rest }, ref,
) {
  const cls = ['btn', `btn-${variant}`, size !== 'md' && `btn-${size}`, block && 'btn-block', loading && 'is-loading', className].filter(Boolean).join(' ')
  return (
    <motion.button
      ref={ref} type={type} className={cls} disabled={disabled || loading} aria-busy={loading || undefined}
      whileTap={disabled || loading ? undefined : { scale: 0.97 }} transition={{ type: 'spring', stiffness: 600, damping: 30 }}
      {...rest}
    >
      <span className="btn-label">{icon}{children}</span>
      {loading && <span className="btn-spin" aria-hidden><span className="spin" /></span>}
    </motion.button>
  )
})

export function IconButton({ label, children, className = '', badge, ...rest }: HTMLMotionProps<'button'> & { label: string; badge?: boolean; children: ReactNode }) {
  return (
    <motion.button type="button" className={`icon-btn ${className}`} aria-label={label} title={label} whileTap={{ scale: 0.92 }} {...rest}>
      {children}
      {badge && <span className="badge-dot" />}
    </motion.button>
  )
}
