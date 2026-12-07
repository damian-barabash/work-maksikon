import { motion } from 'motion/react'
import { useState } from 'react'

export type Bar = { key: string; label: string; a: number; b?: number; tip?: string; highlight?: boolean }

/** stacked bars: `a` = solid grafit, `b` = kobalt stripes on top (brand motif). */
export function BarChart({ data, height = 220, fmt = (n: number) => String(n), legend, integer }: { data: Bar[]; height?: number; fmt?: (n: number) => string; legend?: { a: string; b?: string }; integer?: boolean }) {
  const [hover, setHover] = useState<number | null>(null)
  const raw = Math.max(0, ...data.map((d) => d.a + (d.b ?? 0)))
  const max = raw > 0 ? raw : integer ? 4 : 100 // empty chart → clean 0…100 / 0…4 scale
  const step = integer ? Math.max(1, Math.round(niceStep(Math.max(max, 4)))) : niceStep(max)
  const top = Math.ceil(max / step) * step
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step)
  const labelEvery = data.length > 20 ? 5 : data.length > 10 ? 2 : 1
  return (
    <div className="chart">
      {legend && (
        <div className="chart-legend">
          <span><i style={{ background: 'var(--grafit)' }} />{legend.a}</span>
          {legend.b && <span><i style={{ background: 'var(--stripes)' }} />{legend.b}</span>}
        </div>
      )}
      <div className="chart-body" style={{ height }}>
        <div className="chart-grid">
          {ticks.slice().reverse().map((tk) => <div key={tk} className="chart-tick"><span>{fmt(tk)}</span></div>)}
        </div>
        <div className="chart-bars" onMouseLeave={() => setHover(null)}>
          {data.map((d, i) => {
            const ha = (d.a / top) * 100
            const hb = ((d.b ?? 0) / top) * 100
            return (
              <div key={d.key} className={`chart-col${hover === i ? ' hover' : ''}`} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} tabIndex={0} aria-label={`${d.label}: ${d.tip ?? fmt(d.a + (d.b ?? 0))}`}>
                <div className="chart-stack">
                  {hb > 0 && <motion.div className="bar-b" initial={{ height: 0 }} animate={{ height: `${hb}%` }} transition={{ duration: 0.6, delay: 0.1 + i * 0.012, ease: [0.2, 0.8, 0.2, 1] }} />}
                  <motion.div className={`bar-a${d.highlight ? ' hl' : ''}`} initial={{ height: 0 }} animate={{ height: `${Math.max(ha, d.a > 0 ? 1.5 : 0)}%` }} transition={{ duration: 0.6, delay: i * 0.012, ease: [0.2, 0.8, 0.2, 1] }} />
                </div>
                <div className="chart-x">{i % labelEvery === 0 || d.highlight ? d.label : ''}</div>
                {hover === i && (
                  <div className="chart-tip">
                    <div className="strong">{d.label}</div>
                    <div>{d.tip ?? fmt(d.a + (d.b ?? 0))}</div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
function niceStep(max: number) {
  const raw = max / 4
  const p = Math.pow(10, Math.floor(Math.log10(raw)))
  const n = raw / p
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p
}
