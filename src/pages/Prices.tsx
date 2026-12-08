import { useQueryClient } from '@tanstack/react-query'
import { Check, CopyCheck, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { pickL, useT } from '../lib/i18n'
import { fmtMoney, parseAmount } from '../lib/format'
import { supabase } from '../lib/supabase'
import { errKey } from '../lib/errors'
import { useCatalog } from '../lib/queries'
import { useIsMobile } from '../lib/hooks'
import { Button } from '../ui/Button'
import { Input, Select, Textarea } from '../ui/Field'
import { Empty, ErrorBox, PillTabs, SkRows, Switch } from '../ui/misc'
import { Sheet } from '../ui/Sheet'
import { useConfirm } from '../ui/Confirm'
import { useToast } from '../ui/Toast'
import { TRADES, type Category, type Lang, type Service, type Trade } from '../lib/types'

const UNITS: Service['unit'][] = ['usluga', 'szt', 'mb', 'm2', 'godz', 'punkt', 'wycena']
type Catalog = { categories: Category[]; services: Service[] }

function usePatch() {
  const qc = useQueryClient()
  const toast = useToast()
  const { t } = useT()
  return async (table: 'services' | 'service_categories', id: string, p: Record<string, unknown>) => {
    const snap = qc.getQueryData<Catalog>(['catalog'])
    const key = table === 'services' ? 'services' : 'categories'
    qc.setQueryData<Catalog>(['catalog'], (c) => c && { ...c, [key]: (c[key] as { id: string }[]).map((x) => (x.id === id ? { ...x, ...p } : x)) })
    const { error } = await supabase.from(table).update(table === 'services' ? { ...p, updated_at: new Date().toISOString() } : p).eq('id', id)
    if (error) { qc.setQueryData(['catalog'], snap); toast.err(t(errKey(error))); return false }
    return true
  }
}

/** click-to-edit cell; commits on blur / Enter, Esc cancels */
function Cell({ value, onCommit, kind = 'text', placeholder, className = '', label }: { value: string; onCommit: (v: string) => void; kind?: 'text' | 'money' | 'int'; placeholder?: string; className?: string; label: string }) {
  const [edit, setEdit] = useState(false)
  const [v, setV] = useState(value)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { if (!edit) setV(value) }, [value, edit])
  useEffect(() => { if (edit) ref.current?.select() }, [edit])
  const commit = () => { setEdit(false); if (v.trim() !== value) onCommit(v.trim()) }
  const key = (e: KeyboardEvent) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { setV(value); setEdit(false) } }
  if (edit) return <input ref={ref} className={`cell-input ${className}`} value={v} aria-label={label} inputMode={kind === 'text' ? undefined : 'decimal'} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={key} />
  return <button type="button" className={`cell-btn ${className}${!value ? ' empty' : ''}`} onClick={() => setEdit(true)} aria-label={`${label}: ${value || '—'}`}>{value || placeholder || '—'}</button>
}

export default function Prices() {
  const { t, lang } = useT()
  const mobile = useIsMobile()
  const q = useCatalog()
  const qc = useQueryClient()
  const toast = useToast()
  const patch = usePatch()
  const [search, setSearch] = useState('')
  const [trade, setTrade] = useState<'all' | Trade>('all')
  const [onlyUnc, setOnlyUnc] = useState(false)
  const [showRef, setShowRef] = useState(false)
  const [editSvc, setEditSvc] = useState<Service | 'new' | null>(null)
  const [newCat, setNewCat] = useState<string>('')
  const [editCat, setEditCat] = useState<Category | 'new' | null>(null)
  const data = q.data
  const unconfirmed = (data?.services ?? []).filter((s) => !s.confirmed && s.is_active).length
  const groups = useMemo(() => {
    const n = search.trim().toLowerCase()
    return (data?.categories ?? []).filter((c) => trade === 'all' || c.trade === trade).map((c) => ({
      c, list: (data?.services ?? []).filter((s) => s.category_id === c.id && (!onlyUnc || !s.confirmed)
        && (!n || [s.code, s.name.pl, s.name.en, s.name.ru, s.keywords].join(' ').toLowerCase().includes(n))),
    })).filter((g) => g.list.length || (!n && !onlyUnc))
  }, [data, search, trade, onlyUnc])

  // exact price: price_max mirrors price_min, never "od"
  const price = (s: Service) => async (v: string) => {
    const val = v === '' ? null : parseAmount(v)
    if (val !== null && !(val >= 0)) { toast.err(t('err.validation')); return }
    await patch('services', s.id, { price_min: val, price_max: val, price_from: false })
  }
  const minutes = (s: Service) => async (v: string) => {
    const n = parseInt(v, 10)
    if (!(n >= 15 && n <= 1440)) { toast.err(t('pr.minErr')); return }
    await patch('services', s.id, { included_min: n })
  }
  const rate = (s: Service) => async (v: string) => {
    const n = parseAmount(v)
    if (!(n >= 0)) { toast.err(t('err.validation')); return }
    await patch('services', s.id, { hourly_rate: n })
  }
  const confirm = useConfirm()
  const setAll = async (k: 'included_min' | 'hourly_rate') => {
    const label = k === 'included_min' ? t('pr.includedMin') : t('pr.hourlyRate')
    const n = data?.services.length ?? 0
    const v = await confirm({ title: t('pr.setAllTitle', { what: label }), text: t('pr.setAllText', { n }), confirm: t('pr.setAll'), input: { label, required: true, placeholder: k === 'included_min' ? '90' : '100' } })
    if (!v) return
    const num = k === 'included_min' ? parseInt(v, 10) : parseAmount(v)
    if (k === 'included_min' ? !(num >= 15 && num <= 1440) : !(num >= 0)) { toast.err(k === 'included_min' ? t('pr.minErr') : t('err.validation')); return }
    const { error, count } = await supabase.from('services').update({ [k]: num, updated_at: new Date().toISOString() }, { count: 'exact' }).not('id', 'is', null)
    if (error) { toast.err(t(errKey(error))); return }
    qc.invalidateQueries({ queryKey: ['catalog'] })
    toast.ok(t('pr.setAllDone', { n: count ?? n }))
  }
  const nameL = (s: Service, l: Lang = 'pl') => s.name[l] ?? ''

  return (
    <>
      {!mobile && (
        <div className="page-head">
          <div><h1>{t('pr.title')}</h1><p className="sub">{t('pr.sub')}</p></div>
          <div className="actions"><Button variant="white" icon={<Plus />} onClick={() => setEditCat('new')}>{t('pr.addCategory')}</Button></div>
        </div>
      )}
      <p className="small muted" style={{ maxWidth: 820 }}>{t('pr.termsHint')}</p>
      <div className="filter-row">
        <label className="input-group" style={{ flex: '1 1 220px', maxWidth: 340 }}>
          <Search /><input className="input" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('pr.searchPh')} aria-label={t('common.search')} />
        </label>
        <div style={{ overflowX: 'auto', maxWidth: '100%' }}>
          <PillTabs value={trade} onChange={setTrade} items={[{ id: 'all', label: t('common.all') }, ...TRADES.map((x) => ({ id: x, label: t(`trade.${x}`) }))]} />
        </div>
        <button type="button" className="chip" aria-pressed={onlyUnc} onClick={() => setOnlyUnc(!onlyUnc)}>{t('pr.unconfirmed', { n: unconfirmed })}</button>
        <button type="button" className="chip hide-mobile" aria-pressed={showRef} onClick={() => setShowRef(!showRef)}>{t('pr.showRef')}</button>
      </div>
      {q.isError ? <ErrorBox error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? <div className="card"><SkRows n={8} /></div> : groups.length === 0 ? <div className="card"><Empty title={t('common.noData')} /></div> : groups.map(({ c, list }) => (
        <section key={c.id} className={`card pr-cat${!c.is_active ? ' off' : ''}`}>
          <div className="spread" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
            <div className="row gap-6" style={{ minWidth: 0 }}>
              <h3 className="section-title" style={{ margin: 0 }}>{pickL(c.name, lang)}</h3>
              <span className="tag">{t(`trade.${c.trade}`)}</span>
              {!c.is_active && <span className="tag danger">{t('common.inactive')}</span>}
              {c.is_test && <span className="tag warn">{t('pr.isTest')}</span>}
              <span className="xs muted">{list.length}</span>
            </div>
            <div className="row gap-6">
              <button className="icon-btn plain sm" aria-label={t('pr.editCategory')} onClick={() => setEditCat(c)}><Pencil size={16} /></button>
              <Button size="sm" variant="soft" icon={<Plus />} onClick={() => { setNewCat(c.id); setEditSvc('new') }}>{t('pr.addService')}</Button>
            </div>
          </div>
          {mobile ? (
            <div className="list">
              {list.map((s) => (
                <button key={s.id} className={`list-row${!s.is_active ? ' dim' : ''}`} onClick={() => setEditSvc(s)}>
                  <span className="xs muted" style={{ width: 30 }}>{s.code ?? ''}</span>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="ellipsis">{nameL(s, lang) || nameL(s)}</div>
                    <div className="xs muted">{priceLabel(s, t)} · {t(`pr.unit.${s.unit}`)}</div>
                  </div>
                  {!s.confirmed && <span className="unc-dot" title={t('pr.confirmed')} />}
                </button>
              ))}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="tbl pr-tbl">
                <thead><tr>
                  <th style={{ width: 64 }}>{t('pr.code')}</th><th>{t('pr.namePl')}</th><th style={{ width: 110 }}>{t('pr.unit')}</th>
                  <th className="r" style={{ width: 96 }}>{t('pr.price')}</th>
                  <th className="r" style={{ width: 128 }}><span className="th-act">{t('pr.includedMin')}<button className="icon-btn plain sm" title={t('pr.setAll')} aria-label={`${t('pr.setAll')}: ${t('pr.includedMin')}`} onClick={() => setAll('included_min')}><CopyCheck size={14} /></button></span></th>
                  <th className="r" style={{ width: 150 }}><span className="th-act">{t('pr.hourlyRate')}<button className="icon-btn plain sm" title={t('pr.setAll')} aria-label={`${t('pr.setAll')}: ${t('pr.hourlyRate')}`} onClick={() => setAll('hourly_rate')}><CopyCheck size={14} /></button></span></th>
                  {showRef && <><th>{t('pr.market')}</th><th>{t('pr.owner')}</th><th>{t('pr.recommendation')}</th></>}
                  <th style={{ width: 54 }} title={t('pr.confirmed')}><Check size={15} /></th><th style={{ width: 54 }}>{t('pr.active')}</th><th style={{ width: 48 }} />
                </tr></thead>
                <tbody>
                  {list.map((s) => (
                    <tr key={s.id} className={`${!s.confirmed ? 'unc' : ''}${!s.is_active ? ' dim' : ''}`}>
                      <td><Cell label={t('pr.code')} kind="int" value={s.code?.toString() ?? ''} onCommit={(v) => patch('services', s.id, { code: v ? parseInt(v, 10) || null : null })} /></td>
                      <td><Cell label={t('pr.namePl')} value={nameL(s)} onCommit={(v) => v && patch('services', s.id, { name: { ...s.name, pl: v } })} /></td>
                      <td>
                        <select className="cell-select" value={s.unit} aria-label={t('pr.unit')} onChange={(e) => patch('services', s.id, { unit: e.target.value })}>
                          {UNITS.map((u) => <option key={u} value={u}>{t(`pr.unit.${u}`)}</option>)}
                        </select>
                      </td>
                      <td className="r"><Cell label={t('pr.price')} kind="money" className="r" value={s.price_min?.toString().replace('.', ',') ?? ''} placeholder="—" onCommit={price(s)} /></td>
                      <td className="r"><Cell label={t('pr.includedMin')} kind="int" className="r" value={String(s.included_min)} onCommit={minutes(s)} /></td>
                      <td className="r"><Cell label={t('pr.hourlyRate')} kind="money" className="r" value={String(s.hourly_rate).replace('.', ',')} onCommit={rate(s)} /></td>
                      {showRef && <>
                        <td className="ref"><Cell label={t('pr.market')} value={s.market_price ?? ''} onCommit={(v) => patch('services', s.id, { market_price: v || null })} /></td>
                        <td className="ref"><Cell label={t('pr.owner')} value={s.owner_price ?? ''} onCommit={(v) => patch('services', s.id, { owner_price: v || null })} /></td>
                        <td className="ref"><Cell label={t('pr.recommendation')} value={s.recommendation ?? ''} onCommit={(v) => patch('services', s.id, { recommendation: v || null })} /></td>
                      </>}
                      <td><input type="checkbox" className="cbx" checked={s.confirmed} aria-label={t('pr.confirmed')} onChange={(e) => patch('services', s.id, { confirmed: e.target.checked })} /></td>
                      <td><input type="checkbox" className="cbx" checked={s.is_active} aria-label={t('pr.active')} onChange={(e) => patch('services', s.id, { is_active: e.target.checked })} /></td>
                      <td><button className="icon-btn plain sm" aria-label={t('pr.editService')} onClick={() => setEditSvc(s)}><Pencil size={15} /></button></td>
                    </tr>
                  ))}
                  {list.length === 0 && <tr><td colSpan={showRef ? 12 : 9} className="muted small">{t('common.noData')}</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}
      {mobile && <Button variant="white" block icon={<Plus />} onClick={() => setEditCat('new')}>{t('pr.addCategory')}</Button>}
      <ServiceSheet svc={editSvc} categoryId={newCat} categories={data?.categories ?? []} onClose={() => setEditSvc(null)} onSaved={() => qc.invalidateQueries({ queryKey: ['catalog'] })} />
      <CategorySheet cat={editCat} onClose={() => setEditCat(null)} onSaved={() => qc.invalidateQueries({ queryKey: ['catalog'] })} />
    </>
  )
}

function priceLabel(s: Service, t: ReturnType<typeof useT>['t']) {
  if (s.price_min == null || s.unit === 'wycena') return t('pr.priceIndividual')
  return `${fmtMoney(s.price_min)} · ${t('fx.min', { n: s.included_min })} · +${fmtMoney(s.hourly_rate)}/h`
}

function ServiceSheet({ svc, categoryId, categories, onClose, onSaved }: { svc: Service | 'new' | null; categoryId: string; categories: Category[]; onClose: () => void; onSaved: () => void }) {
  const { t, lang } = useT()
  const toast = useToast()
  const confirm = useConfirm()
  const isNew = svc === 'new'
  const blank = { code: '', category_id: categoryId, pl: '', en: '', ru: '', unit: 'usluga' as Service['unit'], min: '', inc: '90', rate: '100', extra: '', keywords: '', market: '', source: '', rec: '', owner: '', confirmed: false, active: true, test: false }
  const [f, setF] = useState(blank)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!svc) return
    if (svc === 'new') { setF({ ...blank, category_id: categoryId }); return }
    setF({ code: svc.code?.toString() ?? '', category_id: svc.category_id, pl: svc.name.pl ?? '', en: svc.name.en ?? '', ru: svc.name.ru ?? '', unit: svc.unit,
      min: svc.price_min?.toString().replace('.', ',') ?? '', inc: String(svc.included_min), rate: String(svc.hourly_rate).replace('.', ','), extra: svc.extra_note.pl ?? '',
      keywords: svc.keywords, market: svc.market_price ?? '', source: svc.source ?? '', rec: svc.recommendation ?? '', owner: svc.owner_price ?? '', confirmed: svc.confirmed, active: svc.is_active, test: svc.is_test })
  }, [svc, categoryId]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!f.pl.trim()) { toast.err(t('common.required') + ': ' + t('pr.namePl')); return }
    const min = f.min.trim() ? parseAmount(f.min) : null
    const inc = parseInt(f.inc, 10), rate = parseAmount(f.rate)
    if (min !== null && !(min >= 0)) { toast.err(t('err.validation')); return }
    if (!(inc >= 15 && inc <= 1440)) { toast.err(t('pr.minErr')); return }
    if (!(rate >= 0)) { toast.err(t('err.validation')); return }
    const row = {
      code: f.code ? parseInt(f.code, 10) || null : null, category_id: f.category_id, name: { pl: f.pl.trim(), en: f.en.trim() || undefined, ru: f.ru.trim() || undefined },
      unit: f.unit, price_min: min, price_max: min, price_from: false, included_min: inc, hourly_rate: rate, extra_note: f.extra.trim() ? { ...(isNew ? {} : (svc as Service).extra_note), pl: f.extra.trim() } : {},
      keywords: f.keywords.trim(), market_price: f.market || null, source: f.source || null, recommendation: f.rec || null, owner_price: f.owner || null,
      confirmed: f.confirmed, is_active: f.active, is_test: f.test, updated_at: new Date().toISOString(),
    }
    setBusy(true)
    const { error } = isNew ? await supabase.from('services').insert(row) : await supabase.from('services').update(row).eq('id', (svc as Service).id)
    setBusy(false)
    if (error) { toast.err(t(errKey(error))); return }
    toast.ok(t('common.changesSaved')); onSaved(); onClose()
  }
  const del = async () => {
    if (isNew || !svc) return
    if (!(await confirm({ title: t('pr.deleteService'), text: t('pr.deleteHint'), danger: true, confirm: t('common.delete') }))) return
    const { error } = await supabase.from('services').delete().eq('id', svc.id)
    if (error) { toast.err(t(errKey(error))); return }
    toast.ok(t('common.deleted')); onSaved(); onClose()
  }
  return (
    <Sheet open={!!svc} onClose={onClose} variant="drawer" title={isNew ? t('pr.newService') : t('pr.editService')}
      footer={<>{!isNew && <Button variant="danger" icon={<Trash2 />} onClick={del} style={{ marginRight: 'auto' }}>{t('common.delete')}</Button>}<Button variant="soft" onClick={onClose}>{t('common.cancel')}</Button><Button variant="primary" loading={busy} onClick={save}>{t('common.save')}</Button></>}>
      <div className="col gap-16">
        <div className="grid-2">
          <Input label={t('pr.code')} inputMode="numeric" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.replace(/\D/g, '') })} />
          <Select label={t('pr.category')} value={f.category_id} onChange={(e) => setF({ ...f, category_id: e.target.value })}>
            {categories.map((c) => <option key={c.id} value={c.id}>{pickL(c.name, lang)}</option>)}
          </Select>
        </div>
        <Input label={t('pr.namePl')} value={f.pl} onChange={(e) => setF({ ...f, pl: e.target.value })} data-autofocus />
        <div className="grid-2">
          <Input label={t('pr.nameEn')} value={f.en} onChange={(e) => setF({ ...f, en: e.target.value })} />
          <Input label={t('pr.nameRu')} value={f.ru} onChange={(e) => setF({ ...f, ru: e.target.value })} />
        </div>
        <div className="grid-2">
          <Select label={t('pr.unit')} value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value as Service['unit'] })}>{UNITS.map((u) => <option key={u} value={u}>{t(`pr.unit.${u}`)}</option>)}</Select>
          <Input label={t('pr.price')} inputMode="decimal" value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} />
        </div>
        <div className="grid-2">
          <Input label={t('pr.includedMin')} inputMode="numeric" value={f.inc} onChange={(e) => setF({ ...f, inc: e.target.value.replace(/\D/g, '') })} />
          <Input label={t('pr.hourlyRate')} inputMode="decimal" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} />
        </div>
        <Input label={t('pr.extra')} value={f.extra} onChange={(e) => setF({ ...f, extra: e.target.value })} placeholder="+ koszt części" />
        <Textarea label={t('pr.keywords')} rows={2} value={f.keywords} onChange={(e) => setF({ ...f, keywords: e.target.value })} />
        <div className="grid-2">
          <Input label={t('pr.market')} value={f.market} onChange={(e) => setF({ ...f, market: e.target.value })} />
          <Input label={t('pr.owner')} value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value })} />
          <Input label={t('pr.source')} value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} />
          <Input label={t('pr.recommendation')} value={f.rec} onChange={(e) => setF({ ...f, rec: e.target.value })} />
        </div>
        <Switch checked={f.confirmed} onChange={(v) => setF({ ...f, confirmed: v })} label={t('pr.confirmed')} />
        <Switch checked={f.active} onChange={(v) => setF({ ...f, active: v })} label={t('pr.active')} />
        <Switch checked={f.test} onChange={(v) => setF({ ...f, test: v })} label={t('pr.isTest')} />
      </div>
    </Sheet>
  )
}

function CategorySheet({ cat, onClose, onSaved }: { cat: Category | 'new' | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useT()
  const toast = useToast()
  const confirm = useConfirm()
  const isNew = cat === 'new'
  const [f, setF] = useState({ pl: '', en: '', ru: '', slug: '', trade: 'zlota-raczka' as Trade, icon: '', sort: '0', active: true, test: false, dpl: '' })
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!cat) return
    if (cat === 'new') setF({ pl: '', en: '', ru: '', slug: '', trade: 'zlota-raczka', icon: '', sort: '0', active: true, test: false, dpl: '' })
    else setF({ pl: cat.name.pl ?? '', en: cat.name.en ?? '', ru: cat.name.ru ?? '', slug: cat.slug, trade: cat.trade, icon: cat.icon ?? '', sort: String(cat.sort), active: cat.is_active, test: cat.is_test, dpl: cat.description.pl ?? '' })
  }, [cat])
  const slugify = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  const save = async () => {
    if (!f.pl.trim()) { toast.err(t('common.required') + ': ' + t('pr.namePl')); return }
    const row = { name: { pl: f.pl.trim(), en: f.en.trim() || undefined, ru: f.ru.trim() || undefined }, slug: f.slug.trim() || slugify(f.pl), trade: f.trade, icon: f.icon.trim() || null, sort: parseInt(f.sort, 10) || 0, is_active: f.active, is_test: f.test, description: { ...(isNew ? {} : (cat as Category).description), pl: f.dpl.trim() || undefined } }
    setBusy(true)
    const { error } = isNew ? await supabase.from('service_categories').insert(row) : await supabase.from('service_categories').update(row).eq('id', (cat as Category).id)
    setBusy(false)
    if (error) { toast.err(t(errKey(error))); return }
    toast.ok(t('common.changesSaved')); onSaved(); onClose()
  }
  const del = async () => {
    if (isNew || !cat) return
    if (!(await confirm({ title: t('pr.deleteCategory'), text: t('pr.deleteHint'), danger: true, confirm: t('common.delete') }))) return
    const { error } = await supabase.from('service_categories').delete().eq('id', cat.id)
    if (error) { toast.err(t(errKey(error))); return }
    toast.ok(t('common.deleted')); onSaved(); onClose()
  }
  return (
    <Sheet open={!!cat} onClose={onClose} title={isNew ? t('pr.addCategory') : t('pr.editCategory')}
      footer={<>{!isNew && <Button variant="danger" icon={<Trash2 />} onClick={del} style={{ marginRight: 'auto' }}>{t('common.delete')}</Button>}<Button variant="soft" onClick={onClose}>{t('common.cancel')}</Button><Button variant="primary" loading={busy} onClick={save}>{t('common.save')}</Button></>}>
      <div className="col gap-16">
        <Input label={t('pr.namePl')} value={f.pl} onChange={(e) => setF({ ...f, pl: e.target.value })} data-autofocus />
        <div className="grid-2">
          <Input label={t('pr.nameEn')} value={f.en} onChange={(e) => setF({ ...f, en: e.target.value })} />
          <Input label={t('pr.nameRu')} value={f.ru} onChange={(e) => setF({ ...f, ru: e.target.value })} />
        </div>
        <Textarea label={t('pr.descriptionPl')} rows={2} value={f.dpl} onChange={(e) => setF({ ...f, dpl: e.target.value })} />
        <div className="grid-2">
          <Select label={t('pr.trade')} value={f.trade} onChange={(e) => setF({ ...f, trade: e.target.value as Trade })}>{TRADES.map((x) => <option key={x} value={x}>{t(`trade.${x}`)}</option>)}</Select>
          <Input label={t('pr.slug')} value={f.slug} placeholder={slugify(f.pl)} onChange={(e) => setF({ ...f, slug: e.target.value })} />
          <Input label={t('pr.icon')} value={f.icon} onChange={(e) => setF({ ...f, icon: e.target.value })} />
          <Input label={t('pr.sort')} inputMode="numeric" value={f.sort} onChange={(e) => setF({ ...f, sort: e.target.value.replace(/[^\d-]/g, '') })} />
        </div>
        <Switch checked={f.active} onChange={(v) => setF({ ...f, active: v })} label={t('pr.active')} />
        <Switch checked={f.test} onChange={(v) => setF({ ...f, test: v })} label={t('pr.isTest')} />
      </div>
    </Sheet>
  )
}
