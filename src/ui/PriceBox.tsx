import { fmtMoney } from '../lib/format'
import { useT } from '../lib/i18n'
import type { PriceBreakdown } from '../lib/types'

/** rows of a price breakdown (service, travel, materials trip, overtime, total) */
export function PriceRows({ b, title, big }: { b: PriceBreakdown; title?: string; big?: boolean }) {
  const { t } = useT()
  return (
    <div className={`split-box price-rows${big ? ' big' : ''}`}>
      {title && <div className="split-title">{title}</div>}
      <div className="split-row"><span>{t('pc.service')} <span className="xs faint">· {b.base_source === 'agreed' ? t('pc.fromAgreed') : t('pc.fromEstimate')}</span></span><span>{fmtMoney(b.base)}</span></div>
      <div className="split-row"><span>{t('pc.travel')}</span><span>{fmtMoney(b.travel)}</span></div>
      {b.materials_trip && <div className="split-row"><span>{t('pc.trip')}</span><span>{fmtMoney(b.trip)}</span></div>}
      {b.overtime > 0 && <div className="split-row"><span>{t('pc.overtime', { min: b.extra_min })}</span><span>{fmtMoney(b.overtime)}</span></div>}
      <div className="split-row xs muted"><span>{t('pc.time')}</span><span>{t('pc.timeOf', { worked: b.worked_min, allowed: b.allowed_min })}</span></div>
      <div className="split-row price-total"><span>{t('pc.total')}</span><span>{fmtMoney(b.total)}</span></div>
    </div>
  )
}

/** the small-print terms line under a price */
export function PriceTerms({ included, rate, travel, trip }: { included: number; rate: number; travel: number; trip: number }) {
  const { t } = useT()
  return <div className="xs muted price-terms">{t('pc.terms', { min: included, rate: fmtMoney(rate), travel: fmtMoney(travel), trip: fmtMoney(trip) })}</div>
}
