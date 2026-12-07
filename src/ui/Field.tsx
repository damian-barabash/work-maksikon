import { AnimatePresence, motion } from 'motion/react'
import { useId, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { X } from 'lucide-react'

export function Field({ label, hint, error, children, id, className = '' }: { label?: ReactNode; hint?: ReactNode; error?: string | false | null; children: ReactNode; id?: string; className?: string }) {
  return (
    <div className={`field ${className}`}>
      {label && <label htmlFor={id}>{label}</label>}
      {children}
      <AnimatePresence initial={false}>
        {error && (
          <motion.span key="e" className="err" role="alert" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
            {error}
          </motion.span>
        )}
      </AnimatePresence>
      {hint && !error && <span className="hint">{hint}</span>}
    </div>
  )
}

type InputProps = InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode; hint?: ReactNode; error?: string | false | null; wrapClass?: string }
export function Input({ label, hint, error, wrapClass, id, className = '', ...rest }: InputProps) {
  const auto = useId()
  const fid = id ?? auto
  return (
    <Field label={label} hint={hint} error={error} id={fid} className={wrapClass}>
      <input id={fid} className={`input ${className}`} aria-invalid={!!error || undefined}
        onFocus={(e) => { if (rest.inputMode === 'decimal' || rest.type === 'number') e.currentTarget.select(); rest.onFocus?.(e) }} {...rest} />
    </Field>
  )
}

type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: ReactNode; hint?: ReactNode; error?: string | false | null; wrapClass?: string }
export function Textarea({ label, hint, error, wrapClass, id, className = '', ...rest }: TextareaProps) {
  const auto = useId()
  const fid = id ?? auto
  return (
    <Field label={label} hint={hint} error={error} id={fid} className={wrapClass}>
      <textarea id={fid} className={`textarea ${className}`} aria-invalid={!!error || undefined} {...rest} />
    </Field>
  )
}

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & { label?: ReactNode; hint?: ReactNode; error?: string | false | null; wrapClass?: string }
export function Select({ label, hint, error, wrapClass, id, className = '', children, ...rest }: SelectProps) {
  const auto = useId()
  const fid = id ?? auto
  return (
    <Field label={label} hint={hint} error={error} id={fid} className={wrapClass}>
      <select id={fid} className={`select ${className}`} {...rest}>{children}</select>
    </Field>
  )
}

/** chips input for string[] (qualifications, e-mails) */
export function TagInput({ value, onChange, placeholder, label, hint, validate }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string; label?: ReactNode; hint?: ReactNode; validate?: (s: string) => boolean }) {
  const [draft, setDraft] = useState('')
  const [bad, setBad] = useState(false)
  const id = useId()
  const add = () => {
    const v = draft.trim().replace(/,$/, '')
    if (!v) return
    if (validate && !validate(v)) { setBad(true); return }
    if (!value.includes(v)) onChange([...value, v])
    setDraft(''); setBad(false)
  }
  return (
    <Field label={label} hint={hint} id={id}>
      <div className="row-wrap" style={{ marginBottom: value.length ? 4 : 0 }}>
        <AnimatePresence initial={false}>
          {value.map((v) => (
            <motion.span key={v} className="tag" style={{ height: 32, fontSize: 13.5, paddingRight: 4 }} layout initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }}>
              {v}
              <button type="button" className="icon-btn plain sm" style={{ width: 26, height: 26 }} aria-label={`× ${v}`} onClick={() => onChange(value.filter((x) => x !== v))}><X size={14} /></button>
            </motion.span>
          ))}
        </AnimatePresence>
      </div>
      <input id={id} className="input" value={draft} placeholder={placeholder} aria-invalid={bad || undefined}
        onChange={(e) => { setDraft(e.target.value); setBad(false) }}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add() } }}
        onBlur={add} />
    </Field>
  )
}

/** multi-select as toggle chips */
export function ChipSelect<T extends string>({ value, onChange, options, label }: { value: T[]; onChange: (v: T[]) => void; options: { id: T; label: ReactNode }[]; label?: ReactNode }) {
  return (
    <Field label={label}>
      <div className="row-wrap">
        {options.map((o) => {
          const on = value.includes(o.id)
          return (
            <motion.button type="button" key={o.id} className="chip" aria-pressed={on} whileTap={{ scale: 0.95 }}
              onClick={() => onChange(on ? value.filter((x) => x !== o.id) : [...value, o.id])}>
              {o.label}
            </motion.button>
          )
        })}
      </div>
    </Field>
  )
}
