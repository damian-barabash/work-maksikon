// Mail queue worker: email_outbox (queued) → Resend.
// Called by pg_net (trigger on insert + cron every minute) with header x-hook-secret.
// {action:'test'} with an admin JWT queues every template with sample data to the admin's own address.
// Deployed with --no-verify-jwt.
import { caller, cors, json, service } from '../_shared/http.ts'
import { type Ctx, render, SAMPLE, sendResend, TEMPLATES } from '../_shared/mail.ts'

const HOOK = Deno.env.get('HOOK_SECRET') ?? ''
const MAX_AGE_H = 72 // older queued mails are skipped (e.g. backlog before Resend was configured)

async function loadCtx(db: ReturnType<typeof service>): Promise<Ctx & { notify: string[] }> {
  const { data } = await db.from('settings').select('company, phone, email, notify_emails').eq('id', 1).single()
  return { company: data!.company, phone: data!.phone, email: data!.email, notify: data!.notify_emails ?? [] }
}

async function drain(db: ReturnType<typeof service>) {
  if (!Deno.env.get('RESEND_API_KEY')) return { sent: 0, skipped: 0, failed: 0, note: 'RESEND_API_KEY not set — mails stay queued' }
  const ctx = await loadCtx(db)
  let sent = 0, skipped = 0, failed = 0
  for (let round = 0; round < 5; round++) {
    // claim a batch atomically-ish: mark as sending
    const { data: batch } = await db.from('email_outbox').select('*').eq('status', 'queued').order('id').limit(10)
    if (!batch?.length) break
    const ids = batch.map((m) => m.id)
    const { data: claimed } = await db.from('email_outbox').update({ status: 'sending' }).in('id', ids).eq('status', 'queued').select('id')
    const mine = new Set((claimed ?? []).map((c) => c.id))
    for (const m of batch) {
      if (!mine.has(m.id)) continue
      if (Date.now() - new Date(m.created_at).getTime() > MAX_AGE_H * 3600e3) {
        await db.from('email_outbox').update({ status: 'skipped', error: 'too old' }).eq('id', m.id); skipped++; continue
      }
      try {
        const r = render(m.template, m.lang, m.data, ctx)
        const res = await sendResend(m.to_email, r.subject, r.html, r.text, ctx.email)
        if (res.ok) {
          await db.from('email_outbox').update({ status: 'sent', sent_at: new Date().toISOString(), provider_id: res.id, attempts: m.attempts + 1, error: null }).eq('id', m.id); sent++
        } else {
          const attempts = m.attempts + 1
          await db.from('email_outbox').update({ status: attempts >= 5 ? 'failed' : 'queued', attempts, error: res.error }).eq('id', m.id); failed++
          if (res.error?.startsWith('429')) await new Promise((r) => setTimeout(r, 1200))
        }
      } catch (e) {
        await db.from('email_outbox').update({ status: 'failed', attempts: m.attempts + 1, error: String(e).slice(0, 300) }).eq('id', m.id); failed++
      }
      await new Promise((r) => setTimeout(r, 250)) // Resend: max ~5 req/s
    }
  }
  return { sent, skipped, failed }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const db = service()
  const body = await req.json().catch(() => ({}))

  if (body.action === 'test') {
    const c = await caller(req)
    if (c.role !== 'admin' || !c.email) return json({ ok: false, error: 'forbidden' }, 403)
    const lang = ['pl', 'en', 'ru'].includes(body.lang) ? body.lang : 'pl'
    const only: string[] | null = Array.isArray(body.templates) ? body.templates : null
    const rows = TEMPLATES.filter((t) => !only || only.includes(t)).map((t) => ({ to_email: c.email!, template: t, lang, data: SAMPLE }))
    await db.from('email_outbox').insert(rows)
    const r = await drain(db)
    return json({ ok: true, queued: rows.length, ...r })
  }

  if (body.action === 'preview') { // admin: render one template to HTML (for the panel preview)
    const c = await caller(req)
    if (c.role !== 'admin') return json({ ok: false, error: 'forbidden' }, 403)
    const ctx = await loadCtx(db)
    try { return json({ ok: true, ...render(body.template, body.lang ?? 'pl', { ...SAMPLE, ...(body.data ?? {}) }, ctx), templates: TEMPLATES }) }
    catch (e) { return json({ ok: false, error: String(e) }, 400) }
  }

  if (!HOOK || req.headers.get('x-hook-secret') !== HOOK) return json({ ok: false, error: 'forbidden' }, 403)
  return json({ ok: true, ...(await drain(db)) })
})
