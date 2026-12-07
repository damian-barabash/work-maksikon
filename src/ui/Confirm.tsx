import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'
import { useT } from '../lib/i18n'
import { Button } from './Button'
import { Sheet } from './Sheet'

type Opts = {
  title: string
  text?: ReactNode
  confirm?: string
  danger?: boolean
  /** ask for a text (e.g. reason). Returned as the resolved value. */
  input?: { label: string; placeholder?: string; required?: boolean; multiline?: boolean }
}
type Ask = (o: Opts) => Promise<string | false>
const Ctx = createContext<Ask>(null!)

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const { t } = useT()
  const [opts, setOpts] = useState<Opts | null>(null)
  const [val, setVal] = useState('')
  const [touched, setTouched] = useState(false)
  const res = useRef<(v: string | false) => void>(() => {})
  const ask = useCallback<Ask>((o) => new Promise((resolve) => {
    res.current = resolve; setVal(''); setTouched(false); setOpts(o)
  }), [])
  const close = (v: string | false) => { res.current(v); setOpts(null) }
  const invalid = !!opts?.input?.required && !val.trim()
  return (
    <Ctx.Provider value={ask}>
      {children}
      <Sheet
        open={!!opts} onClose={() => close(false)} title={opts?.title}
        footer={<>
          <Button variant="soft" onClick={() => close(false)}>{t('common.cancel')}</Button>
          <Button variant={opts?.danger ? 'danger' : 'primary'} data-autofocus={!opts?.input || undefined}
            onClick={() => { setTouched(true); if (!invalid) close(val.trim() || 'ok') }}>
            {opts?.confirm ?? t('common.confirm')}
          </Button>
        </>}
      >
        {opts?.text && <div className="muted" style={{ fontSize: 15 }}>{opts.text}</div>}
        {opts?.input && (
          <div className="field mt-16">
            <label htmlFor="confirm-input">{opts.input.label}</label>
            {opts.input.multiline
              ? <textarea id="confirm-input" data-autofocus className="textarea" value={val} placeholder={opts.input.placeholder} onChange={(e) => setVal(e.target.value)} aria-invalid={touched && invalid} />
              : <input id="confirm-input" data-autofocus className="input" value={val} placeholder={opts.input.placeholder} onChange={(e) => setVal(e.target.value)} aria-invalid={touched && invalid}
                  onKeyDown={(e) => { if (e.key === 'Enter') { setTouched(true); if (!invalid) close(val.trim() || 'ok') } }} />}
            {touched && invalid && <span className="err">{t('common.required')}</span>}
          </div>
        )}
      </Sheet>
    </Ctx.Provider>
  )
}
export const useConfirm = () => useContext(Ctx)
