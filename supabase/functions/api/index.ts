// Public API for maksikon.pl (deployed with --no-verify-jwt; callers send the publishable key).
// actions: estimate · ticket (step 1) · update (step 2) · ping · slots · apply · recover · link (resend order link)
import Anthropic from 'npm:@anthropic-ai/sdk@0.71.0'
import { clientIp, cors, json, PANEL_URL, service, sha256 } from '../_shared/http.ts'

const db = service()
const MODEL = 'claude-haiku-5-5'
const LANGS = ['pl', 'en', 'ru']

// ───────────────────────── catalogue cache (5 min) ─────────────────────────
type Svc = { id: string; code: number; unit: string; price_min: number | null; price_max: number | null; price_from: boolean; included_min: number; hourly_rate: number; name: Record<string, string>; extra_note: Record<string, string>; keywords: string; trade: string; cat: Record<string, string> }
let CAT: { at: number; list: Svc[]; settings: any; prompt: string } | null = null

async function catalogue() {
  if (CAT && Date.now() - CAT.at < 300_000) return CAT
  const [{ data: s }, { data: settings }] = await Promise.all([
    db.from('services').select('id, code, unit, price_min, price_max, price_from, included_min, hourly_rate, name, extra_note, keywords, service_categories!inner(name, trade, is_active)').eq('is_active', true).eq('service_categories.is_active', true).order('code'),
    db.from('settings').select('*').eq('id', 1).single(),
  ])
  if (!settings || !s?.length) throw new Error('catalogue unavailable')
  const list: Svc[] = (s ?? []).map((r: any) => ({ ...r, trade: r.service_categories.trade, cat: r.service_categories.name }))
  // Compact, stable catalogue → cached system prompt (identical bytes between requests = cache hits)
  const lines = list.map((v) => `${v.code}|${v.trade}|${v.unit}|${v.name.pl}${v.keywords ? ' (' + v.keywords + ')' : ''}`)
  const prompt = `You classify home-repair requests for Maksikon (Warsaw handyman service: electrician, plumber, handyman, renovation).
Input: a short description from a client (Polish, English, Russian or Ukrainian, often informal, may contain typos).
Task: pick the catalogue services that best match the described job (1–4 items, most relevant first) and quantities.
Rules:
- Use ONLY codes from the catalogue. If nothing fits a home repair/installation, return items=[] and out_of_scope=true.
- qty: for unit szt/punkt use the number of pieces mentioned (default 1 when clearly one). For m2, mb, godz use the stated amount; if the amount is NOT stated and it matters for the price, set qty=null and set needs to that item's code with a very short, friendly question in the client's language (e.g. "Ile metrów kwadratowych ścian?", "How many square metres?", "Сколько квадратных метров?"). Only one needs item.
- If the client states an amount ("20 m2 ścian", "5 metrów", "3 gniazdka"), use exactly that number as qty and do NOT ask (needs=null).
- Rough room-size hints are fine to convert (e.g. "pokój 15 m2 podłogi" ≈ walls+ceiling 55 m2 for painting) — then qty is known.
- One item per DISTINCT job the client describes. Never stack overlapping items for the same problem (e.g. a power outage = ONE item such as "Brak prądu w mieszkaniu (diagnostyka)", not diagnosis + short circuit + fuse). Typically 1–2 items.
- Prefer the specific service when the job is clear; use a diagnosis item only when the cause is unknown ("nie działa prąd", "coś cieknie").
- Do NOT add the call-out fee (code 9); the system adds travel automatically.
- urgent=true when it is an emergency now (no power, active leak/flood, sparks, smell of burning, locked out, no water).
- trade: the main trade (elektryk | hydraulik | zlota-raczka | remont).
- summary: max 12 words in the client's language naming what will be done (no prices).
Catalogue (code|trade|unit|name):
${lines.join('\n')}`
  CAT = { at: Date.now(), list, settings, prompt }
  return CAT
}

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['items', 'needs', 'urgent', 'trade', 'summary', 'out_of_scope'],
  properties: {
    items: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['code', 'qty'], properties: { code: { type: 'integer' }, qty: { type: ['number', 'null'] } } } },
    needs: { type: ['object', 'null'], additionalProperties: false, required: ['code', 'question'], properties: { code: { type: 'integer' }, question: { type: 'string' } } },
    urgent: { type: 'boolean' },
    trade: { type: 'string', enum: ['elektryk', 'hydraulik', 'zlota-raczka', 'remont'] },
    summary: { type: 'string' },
    out_of_scope: { type: 'boolean' },
  },
}

type AiOut = { items: { code: number; qty: number | null }[]; needs: { code: number; question: string } | null; urgent: boolean; trade: string; summary: string; out_of_scope: boolean }

/** Server-side exact price — prices always come from the DB, never from the model.
 *  price = Σ qty × service price (covers `included_min` of work, default 90 min).
 *  Extra (shown small on the site): dojazd up to travel_fee, materials trip fee, overtime per started step at hourly_rate. */
function priceUp(ai: AiOut, lang: string, cat: NonNullable<typeof CAT>) {
  const st = cat.settings
  const byCode = new Map(cat.list.map((s) => [s.code, s]))
  let price = 0, individual = false, included = 0, rate = 0
  const items = ai.items.map((i) => byCode.get(i.code) ? { i, s: byCode.get(i.code)! } : null).filter(Boolean).slice(0, 4).map(({ i, s }: any) => {
    const qtyKnown = i.qty != null && i.qty > 0
    const qty = qtyKnown ? Math.min(Number(i.qty), 10000) : 1
    const unitPrice = s.price_min == null ? null : Number(s.price_min)
    if (unitPrice == null) individual = true
    else price += qty * unitPrice
    included = Math.max(included, Number(s.included_min ?? 0))
    rate = Math.max(rate, Number(s.hourly_rate ?? 0))
    return { code: s.code, name: s.name[lang] ?? s.name.pl, unit: s.unit, qty, qty_known: qtyKnown || !['m2', 'mb', 'godz'].includes(s.unit), unit_price: unitPrice, included_min: Number(s.included_min), hourly_rate: Number(s.hourly_rate), extra: s.extra_note?.[lang] ?? s.extra_note?.pl ?? null }
  })
  const needs = ai.needs && byCode.has(ai.needs.code) ? { code: ai.needs.code, unit: byCode.get(ai.needs.code)!.unit, question: ai.needs.question } : null
  const has = items.some((x) => x.unit_price != null)
  const p = has ? Math.round(price) : null
  return {
    items, needs, individual,
    price: p, low: p, high: p, // low/high kept for older clients
    included_min: included || Number(st.default_included_min ?? 90),
    hourly_rate: rate || Number(st.default_hourly_rate ?? 100),
    overtime_step_min: Number(st.overtime_step_min ?? 60),
    travel_fee: Number(st.travel_fee ?? 30), // maximum dojazd
    materials_trip_fee: Number(st.materials_trip_fee ?? 70),
    materials_trip_min: Number(st.materials_trip_min ?? 70),
    urgent: !!ai.urgent, trade: ai.trade, summary: ai.summary, out_of_scope: !!ai.out_of_scope || items.length === 0,
  }
}

async function estimate(body: any, ipHash: string) {
  const text = String(body.text ?? '').trim().slice(0, 800)
  const lang = LANGS.includes(body.lang) ? body.lang : 'pl'
  if (text.length < 5) return json({ ok: false, error: 'too_short' }, 400)
  const cat = await catalogue()
  if (!cat.settings.ai_enabled) return json({ ok: true, fallback: true })

  const norm = text.toLowerCase().replace(/\s+/g, ' ').replace(/[^\p{L}\p{N} ,.]/gu, '')
  const hash = await sha256(`${lang}|${norm}`)
  const { data: hit } = await db.from('estimate_cache').select('result').eq('hash', hash).maybeSingle()
  if (hit) {
    db.from('estimate_cache').update({ hits: 1 }).eq('hash', hash).then(() => {}) // touch
    await db.from('estimate_log').insert({ ip_hash: ipHash, cached: true })
    return json({ ok: true, fallback: false, cached: true, ...priceUp(hit.result as AiOut, lang, cat) })
  }

  // budget guards
  const hourAgo = new Date(Date.now() - 3600e3).toISOString()
  const dayStart = new Date(Date.now() - 86400e3).toISOString()
  const [{ count: perIp }, { count: perDay }] = await Promise.all([
    db.from('estimate_log').select('id', { count: 'exact', head: true }).eq('ip_hash', ipHash).eq('cached', false).gte('at', hourAgo),
    db.from('estimate_log').select('id', { count: 'exact', head: true }).eq('cached', false).gte('at', dayStart),
  ])
  if ((perIp ?? 0) >= cat.settings.ai_ip_hourly_limit || (perDay ?? 0) >= cat.settings.ai_daily_limit) {
    return json({ ok: true, fallback: true, reason: 'limit' })
  }

  try {
    const client = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY')!, maxRetries: 1, timeout: 15_000 })
    const res = await client.messages.create({
      model: MODEL,
      max_tokens: 400,
      thinking: { type: 'disabled' },
      // @ts-ignore output_config is supported by the API; SDK typing may lag
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      system: [{ type: 'text', text: cat.prompt, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: `Client language: ${lang}\nDescription: """${text}"""` }],
    } as any)
    if (res.stop_reason === 'refusal') return json({ ok: true, fallback: true, reason: 'refusal' })
    const block = res.content.find((b: any) => b.type === 'text') as any
    const ai = JSON.parse(block?.text ?? '{}') as AiOut
    if (!Array.isArray(ai.items)) throw new Error('bad output')
    const u: any = res.usage ?? {}
    await Promise.all([
      db.from('estimate_log').insert({ ip_hash: ipHash, cached: false, input_tokens: u.input_tokens, output_tokens: u.output_tokens, cache_read_tokens: u.cache_read_input_tokens }),
      db.from('estimate_cache').upsert({ hash, input: text, result: ai }),
    ])
    return json({ ok: true, fallback: false, ...priceUp(ai, lang, cat) })
  } catch (e) {
    console.error('estimate', e)
    return json({ ok: true, fallback: true, reason: 'error' })
  }
}

// ───────────────────────── validation helpers ─────────────────────────
const s = (v: unknown, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const phoneOk = (p: string) => /^\+?[0-9][0-9 ()-]{7,18}$/.test(p) && p.replace(/\D/g, '').length >= 9
const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)
const randHex = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('')

function dataUrl(d: unknown): { bytes: Uint8Array; type: string } | null {
  const m = typeof d === 'string' ? d.match(/^data:([\w/+.-]+);base64,(.+)$/) : null
  if (!m) return null
  const bin = atob(m[2])
  return { bytes: Uint8Array.from(bin, (c) => c.charCodeAt(0)), type: m[1] }
}
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf', 'image/heic': 'heic' }

async function recalc(items: unknown, lang: string) {
  if (!Array.isArray(items) || !items.length) return null
  const cat = await catalogue()
  const ai: AiOut = { items: items.slice(0, 4).map((i: any) => ({ code: Number(i.code), qty: i.qty == null ? null : Number(i.qty) })), needs: null, urgent: false, trade: '', summary: '', out_of_scope: false }
  const r = priceUp(ai, lang, cat)
  return { items: r.items.map((i) => ({ code: i.code, name: i.name, qty: i.qty, unit: i.unit, unit_price: i.unit_price })), price: r.price, low: r.price, high: r.price, included_min: r.included_min, hourly_rate: r.hourly_rate, individual: r.individual }
}

// ───────────────────────── step 1: create ticket ─────────────────────────
async function ticket(body: any, ipHash: string) {
  if (s(body.hp)) return json({ ok: true, number: 'MK-0000-0000', token: 'x' }) // honeypot
  const lang = LANGS.includes(body.lang) ? body.lang : 'pl'
  const description = s(body.description, 2000), phone = s(body.phone, 30)
  const fields: string[] = []
  if (description.length < 5) fields.push('description')
  if (!phoneOk(phone)) fields.push('phone')
  if (body.consent !== true) fields.push('consent')
  if (body.email && !emailOk(s(body.email, 200))) fields.push('email')
  if (fields.length) return json({ ok: false, error: 'validation', fields }, 400)
  const { data: allowed } = await db.rpc('rate_check', { p_ip: ipHash, p_kind: 'ticket', p_limit: 6, p_window: '1 hour' })
  if (!allowed) return json({ ok: false, error: 'rate_limited' }, 429)

  const est = await recalc(body.items, lang)
  const trade = ['elektryk', 'hydraulik', 'zlota-raczka', 'remont'].includes(body.trade) ? body.trade : null
  const token = randHex(16)
  const { data, error } = await db.rpc('create_ticket', {
    p: {
      description, phone, lang, email: s(body.email, 200) || null, urgent: !!body.urgent, trade,
      estimate: est ? { ...est, summary: s(body.summary, 200) || null } : null,
    },
    p_token: token,
  })
  if (error) { console.error(error); return json({ ok: false, error: 'server' }, 500) }
  return json({ ok: true, number: data.number, token, view: data.view_token })
}

// ───────────────────────── step 2: details / slot / master ─────────────────────────
async function update(body: any) {
  const number = s(body.number, 20), token = s(body.token, 64)
  const lang = LANGS.includes(body.lang) ? body.lang : 'pl'
  const email = s(body.email, 200)
  if (email && !emailOk(email)) return json({ ok: false, error: 'validation', fields: ['email'] }, 400)
  const p: Record<string, unknown> = {}
  for (const k of ['client_name', 'address', 'city', 'district', 'postal_code', 'preferred_time', 'description_more']) if (body[k] != null) p[k] = s(body[k], k === 'description_more' ? 1500 : 200)
  if (email) p.email = email
  if ('requested_at' in body) p.requested_at = body.requested_at ? new Date(body.requested_at).toISOString() : ''
  if ('preferred_master_id' in body) p.preferred_master_id = /^[0-9a-f-]{36}$/.test(body.preferred_master_id ?? '') ? body.preferred_master_id : ''
  if (body.details && typeof body.details === 'object') {
    const d: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(body.details).slice(0, 30)) d[k.slice(0, 40)] = typeof v === 'string' ? v.slice(0, 500) : typeof v === 'boolean' || typeof v === 'number' ? v : Array.isArray(v) ? v.slice(0, 10).map((x) => String(x).slice(0, 60)) : null
    p.details = d
  }
  if (Array.isArray(body.items)) p.estimate = await recalc(body.items, lang)
  if (body.complete === true) p.complete = true

  const { data, error } = await db.rpc('ticket_client_update', { p_number: number, p_token: token, p })
  if (error) { console.error(error); return json({ ok: false, error: 'server' }, 500) }
  if (data?.error) return json({ ok: false, error: data.error }, 403)

  // photos (max 6 total, ≤ 2.5 MB each)
  if (Array.isArray(body.photos) && body.photos.length) {
    const { data: t } = await db.from('tickets').select('id, photos').eq('number', number.toUpperCase()).single()
    const paths: string[] = [...(t!.photos ?? [])]
    for (const ph of body.photos.slice(0, Math.max(0, 6 - paths.length))) {
      const f = dataUrl(ph)
      if (!f || !f.type.startsWith('image/') || f.bytes.length > 2_500_000) continue
      const path = `${number.toUpperCase()}/${Date.now()}-${randHex(3)}.${EXT[f.type] ?? 'jpg'}`
      const up = await db.storage.from('ticket-photos').upload(path, f.bytes, { contentType: f.type })
      if (!up.error) paths.push(path)
    }
    await db.rpc('ticket_set_photos', { p_id: t!.id, p_photos: paths })
  }
  const { data: ph } = await db.from('tickets').select('photos').eq('number', number.toUpperCase()).single()
  return json({ ok: true, link_sent: !!data.link_sent, email: data.email ?? null, photos: (ph?.photos ?? []).length })
}

async function ping(body: any) {
  await db.rpc('ticket_client_ping', { p_number: s(body.number, 20), p_token: s(body.token, 64), p_left: body.left === true })
  return json({ ok: true })
}

async function slots(body: any) {
  const trade = ['elektryk', 'hydraulik', 'zlota-raczka', 'remont'].includes(body.trade) ? body.trade : null
  const { data, error } = await db.rpc('available_slots', { p_trade: trade, p_days: 14, p_window_min: 120, p_lead_min: 120 })
  if (error) { console.error(error); return json({ ok: false, error: 'server' }, 500) }
  return json({ ok: true, ...data })
}

// ───────────────────────── recruitment ─────────────────────────
async function apply(body: any, ipHash: string) {
  if (s(body.hp)) return json({ ok: true })
  const full_name = s(body.full_name, 120), phone = s(body.phone, 30), email = s(body.email, 200)
  const fields: string[] = []
  if (full_name.length < 3) fields.push('full_name')
  if (!phoneOk(phone)) fields.push('phone')
  if (!emailOk(email)) fields.push('email')
  if (body.consent !== true) fields.push('consent')
  if (fields.length) return json({ ok: false, error: 'validation', fields }, 400)
  const { data: allowed } = await db.rpc('rate_check', { p_ip: ipHash, p_kind: 'apply', p_limit: 4, p_window: '1 hour' })
  if (!allowed) return json({ ok: false, error: 'rate_limited' }, 429)
  const arr = (v: unknown, n = 20) => (Array.isArray(v) ? v.slice(0, n).map((x) => String(x).slice(0, 80)) : [])
  const id = crypto.randomUUID()
  const files: string[] = []
  let total = 0
  for (const f of Array.isArray(body.files) ? body.files.slice(0, 4) : []) {
    const d = dataUrl(f?.data)
    if (!d || !EXT[d.type]) continue
    total += d.bytes.length
    if (d.bytes.length > 8_000_000 || total > 12_500_000) continue
    const safe = s(f.name, 80).replace(/[^\w.-]+/g, '_') || `plik.${EXT[d.type]}`
    const path = `${id}/${Date.now()}-${safe}`
    const up = await db.storage.from('applications').upload(path, d.bytes, { contentType: d.type })
    if (!up.error) files.push(path)
  }
  const { error } = await db.from('applications').insert({
    id, full_name, phone, email, city: s(body.city, 80) || null, districts: arr(body.districts, 40), trades: arr(body.trades), services: arr(body.services, 60),
    experience_years: Number.isFinite(+body.experience_years) ? Math.min(60, Math.max(0, Math.round(+body.experience_years))) : null,
    qualifications: arr(body.qualifications), employment: arr(body.employment).filter((x) => ['b2b', 'zlecenie'].includes(x)),
    has_car: typeof body.has_car === 'boolean' ? body.has_car : null, has_tools: typeof body.has_tools === 'boolean' ? body.has_tools : null,
    work_status: s(body.work_status, 120) || null, languages: arr(body.languages), hours_per_week: s(body.hours_per_week, 40) || null,
    start_date: s(body.start_date, 40) || null, about: s(body.about, 3000) || null, files, lang: LANGS.includes(body.lang) ? body.lang : 'pl',
  })
  if (error) { console.error(error); return json({ ok: false, error: 'server' }, 500) }
  return json({ ok: true })
}

// ───────────────────────── resend the private order link ─────────────────────────
async function link(body: any, ipHash: string) {
  const number = s(body.number, 20).toUpperCase(), email = s(body.email, 200).toLowerCase()
  if (!/^MK-\d{4}-\d{4}$/.test(number) || !emailOk(email)) return json({ ok: false, error: 'validation' }, 400)
  const { data: allowed } = await db.rpc('rate_check', { p_ip: ipHash, p_kind: 'link', p_limit: 5, p_window: '1 hour' })
  if (!allowed) return json({ ok: false, error: 'rate_limited' }, 429)
  const { data: t } = await db.from('tickets').select('number, view_token, email, lang, client_name').eq('number', number).maybeSingle()
  if (t?.email && t.email.toLowerCase() === email) {
    await db.rpc('enqueue_mail', { p_to: email, p_template: 'client_link', p_lang: t.lang, p_data: { number: t.number, token: t.view_token, client_name: t.client_name } })
  }
  return json({ ok: true }) // same answer whether or not it matched
}

// ───────────────────────── password recovery (panel) ─────────────────────────
async function recover(body: any, ipHash: string) {
  const email = s(body.email, 200).toLowerCase()
  if (!emailOk(email)) return json({ ok: true })
  const { data: allowed } = await db.rpc('rate_check', { p_ip: ipHash, p_kind: 'recover', p_limit: 5, p_window: '1 hour' })
  if (!allowed) return json({ ok: true })
  const { data: prof } = await db.from('profiles').select('id, lang, is_active').eq('email', email).maybeSingle()
  if (!prof?.is_active) return json({ ok: true })
  const { data: link, error } = await db.auth.admin.generateLink({ type: 'recovery', email, options: { redirectTo: `${PANEL_URL}/set-password` } })
  if (error) { console.error(error); return json({ ok: true }) }
  await db.rpc('enqueue_mail', { p_to: email, p_template: 'password_reset', p_lang: prof.lang, p_data: { link: link.properties.action_link } })
  return json({ ok: true })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405)
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object') return json({ ok: false, error: 'bad_json' }, 400)
  const ipHash = (await sha256('mk|' + clientIp(req))).slice(0, 32)
  try {
    switch (body.action) {
      case 'estimate': return await estimate(body, ipHash)
      case 'ticket': return await ticket(body, ipHash)
      case 'update': return await update(body)
      case 'ping': return await ping(body)
      case 'slots': return await slots(body)
      case 'apply': return await apply(body, ipHash)
      case 'recover': return await recover(body, ipHash)
      case 'link': return await link(body, ipHash)
      default: return json({ ok: false, error: 'unknown_action' }, 400)
    }
  } catch (e) {
    console.error(body.action, e)
    return json({ ok: false, error: 'server' }, 500)
  }
})
