import { Fragment } from 'react'
import { ArrowLeft, Mail, MapPin, MessageSquare, Navigation, Phone } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { useT } from '../lib/i18n'
import { fmtDateTime, fmtMoney, mapsHref, smsHref, telHref } from '../lib/format'
import { jobPhotoUrl, servicePrice, useGeo, usePricePreview, useReport, useSignedUrls, useTicket } from '../lib/queries'
import { PhotoGrid } from '../ui/Photos'
import { PriceRows, PriceTerms } from '../ui/PriceBox'
import { fullAddress } from '../lib/ticket'
import { Empty, StatusBadge, PageLoader } from '../ui/misc'
import { JobActions } from './jobs'
import type { DictKey } from '../lib/dict'

const DETAIL_KEYS = ['property', 'floor', 'elevator', 'parking', 'access', 'who_present', 'materials', 'invoice', 'contact_pref', 'best_call_time', 'notes']

export function MasterTicket() {
  const { id } = useParams()
  const { t, lang } = useT()
  const q = useTicket(id)
  const geo = useGeo()
  const x = q.data
  const photos = useSignedUrls('ticket-photos', x?.photos ?? [])
  const report = useReport(x?.id, x?.status === 'done')
  const pv = usePricePreview(x?.id, { enabled: !!x && x.status !== 'done' && x.status !== 'cancelled' })
  if (q.isLoading && !x) return <PageLoader />
  if (!x) return <div className="card"><Empty title={t('tk.notFound')} action={<Link to="/" className="btn btn-dark">{t('misc.toHome')}</Link>} /></div>
  const addr = fullAddress(x, geo.data?.cities, geo.data?.districts)
  const details = Object.entries(x.details ?? {}).filter(([k, v]) => DETAIL_KEYS.includes(k) && v !== null && v !== '' && v !== undefined)
  return (
    <>
      <div className="row" style={{ gap: 12 }}>
        <Link to="/zlecenia" className="icon-btn" aria-label={t('common.back')}><ArrowLeft /></Link>
        <div className="grow"><h1 style={{ fontSize: 26 }}>{x.number}</h1><div className="small muted">{x.scheduled_at ? fmtDateTime(x.scheduled_at, lang) : ''}</div></div>
        <StatusBadge status={x.status} pill />
      </div>
      {x.status === 'cancelled' && <div className="alert danger">{t('mt.cancelledByOffice')}{x.cancel_reason ? ` — ${x.cancel_reason}` : ''}</div>}
      <JobActions x={x} compact />
      <section className="card col gap-12">
        <h3 className="section-title">{t('mt.jobDetails')}</h3>
        {x.urgent && <span className="tag urgent" style={{ alignSelf: 'flex-start' }}>{t('tk.urgentTag')}</span>}
        <p className="td-desc" style={{ fontSize: 17 }}>{x.description}</p>
        {x.photos.length > 0 && (
          <PhotoGrid size={92} loading={photos.isLoading} photos={x.photos.map((p) => ({ key: p, url: photos.data?.find((d) => d.path === p)?.url ?? null }))} />
        )}
        {x.status === 'done' && x.price_breakdown ? (
          <PriceRows b={x.price_breakdown} title={t('mt.finalPrice')} big />
        ) : servicePrice(x) != null && (
          <div className="panel">
            <div className="small muted">{t('mt.servicePrice')}</div>
            <div className="display strong" style={{ fontSize: 28 }}>{fmtMoney(x.final_price ?? servicePrice(x))}</div>
            {pv.data && <PriceTerms included={pv.data.included_min} rate={pv.data.hourly_rate} travel={pv.data.travel_max} trip={pv.data.trip_fee} />}
            {x.price_note && <div className="small mt-4">{x.price_note}</div>}
          </div>
        )}
        {x.after_photos.length > 0 && (
          <div><div className="xs muted mb-6">{t('rz.afterPhotos')}</div><PhotoGrid size={92} photos={x.after_photos.map((p) => ({ key: p, url: jobPhotoUrl(p) }))} /></div>
        )}
        {details.length > 0 && (
          <dl className="kv">{details.map(([k, v]) => <Fragment key={k}><dt>{t(`det.${k}` as DictKey)}</dt><dd>{typeof v === 'boolean' ? (v ? t('common.yes') : t('common.no')) : String(v)}</dd></Fragment>)}</dl>
        )}
      </section>
      <section className="card col gap-12">
        <h3 className="section-title">{t('td.client')}</h3>
        <div className="strong" style={{ fontSize: 18 }}>{x.client_name || x.phone}</div>
        <div className="grid-2">
          <a className="btn btn-dark btn-lg" href={telHref(x.phone)}><Phone size={20} />{t('common.call')}</a>
          <a className="btn btn-soft btn-lg" href={smsHref(x.phone)}><MessageSquare size={20} />{t('common.sms')}</a>
        </div>
        {x.email && <a className="small" href={`mailto:${x.email}`}><Mail size={14} style={{ display: 'inline', verticalAlign: -2 }} /> {x.email}</a>}
      </section>
      {addr && (
        <section className="card col gap-12">
          <h3 className="section-title">{t('common.address')}</h3>
          <div className="row" style={{ alignItems: 'flex-start' }}><MapPin size={20} style={{ flex: 'none', marginTop: 2 }} /><span style={{ fontSize: 17 }}>{addr}</span></div>
          <a className="btn btn-primary btn-lg" href={mapsHref(addr)} target="_blank" rel="noreferrer"><Navigation size={20} />{t('common.navigate')}</a>
        </section>
      )}
      {x.status === 'done' && report.data && (
        <section className="card">
          <h3 className="section-title">{t('mt.settled')}</h3>
          <div className="split-box">
            <div className="split-row"><span>{t('rp.received')}</span><span>{fmtMoney(report.data.total)}</span></div>
            <div className="split-row"><span>{t('rp.yourShare')}</span><span className="strong">{fmtMoney(report.data.master_share)}</span></div>
            <div className="split-row"><span>{t('rp.companyShare', { pct: report.data.commission_pct })}</span><span>{fmtMoney(report.data.company_share)}</span></div>
          </div>
        </section>
      )}
    </>
  )
}
