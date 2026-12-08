// Account management for the panel — admin only.
// actions: create · update · invite · delete · delete_ticket (owner only)
// Owner (profiles.is_owner, "główny administrator"): cannot be deleted, deactivated or demoted;
// only the owner creates/changes/deletes other admins and deletes tickets permanently.
import { caller, cors, json, PANEL_URL, service } from '../_shared/http.ts'

const ROLES = ['admin', 'manager', 'master']
const LABEL: Record<string, string> = { admin: 'Administrator', manager: 'Manager', master: 'Fachowiec' }

async function setPasswordLink(db: ReturnType<typeof service>, email: string, type: 'invite' | 'recovery' = 'recovery') {
  const { data, error } = await db.auth.admin.generateLink({ type, email, options: { redirectTo: `${PANEL_URL}/set-password` } } as any)
  if (error) throw error
  return data.properties.action_link as string
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const me = await caller(req)
  if (me.role !== 'admin') return json({ ok: false, error: 'forbidden' }, 403)
  const db = service()
  const b = await req.json().catch(() => ({}))
  const { data: meProf } = await db.from('profiles').select('is_owner').eq('id', me.id).single()
  const iAmOwner = !!meProf?.is_owner
  const target = async (id: string) =>
    (await db.from('profiles').select('id, email, full_name, role, lang, is_owner, is_active').eq('id', id).maybeSingle()).data

  try {
    if (b.action === 'create') {
      const email = String(b.email ?? '').trim().toLowerCase()
      const role = ROLES.includes(b.role) ? b.role : 'master'
      const lang = ['pl', 'en', 'ru'].includes(b.lang) ? b.lang : 'pl'
      if (role === 'admin' && !iAmOwner) return json({ ok: false, error: 'owner_only' }, 403)
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json({ ok: false, error: 'email' }, 400)
      if (!String(b.full_name ?? '').trim()) return json({ ok: false, error: 'full_name' }, 400)
      if (b.password && String(b.password).length < 8) return json({ ok: false, error: 'password_short' }, 400)
      const password = b.password ? String(b.password) : crypto.randomUUID() + 'Aa1!'
      const { data, error } = await db.auth.admin.createUser({
        email, password, email_confirm: true,
        app_metadata: { role },
        user_metadata: { full_name: String(b.full_name).trim(), phone: b.phone ?? null, lang },
      })
      if (error) return json({ ok: false, error: /already/i.test(error.message) ? 'exists' : error.message }, 400)
      const id = data.user.id
      // make sure profile/role are right (app_metadata is written after the insert trigger)
      await db.from('profiles').upsert({ id, role, full_name: String(b.full_name).trim(), phone: b.phone ?? null, email, lang })
      if (role === 'master') await db.from('masters').upsert({ id }, { onConflict: 'id', ignoreDuplicates: true })
      else await db.from('masters').delete().eq('id', id)
      const link = await setPasswordLink(db, email)
      await db.rpc('enqueue_mail', {
        p_to: email, p_template: role === 'master' ? 'master_welcome' : 'staff_welcome', p_lang: lang,
        p_data: { name: String(b.full_name).trim(), email, link, role_label: LABEL[role] },
      })
      return json({ ok: true, id })
    }

    if (b.action === 'update') {
      const id = String(b.id ?? '')
      if (!id) return json({ ok: false, error: 'id' }, 400)
      const t = await target(id)
      if (!t) return json({ ok: false, error: 'not_found' }, 404)
      const roleChange = b.role && b.role !== t.role
      if (t.is_owner && (roleChange || b.is_active === false)) return json({ ok: false, error: 'owner_protected' }, 403)
      if (t.is_owner && id !== me.id) return json({ ok: false, error: 'owner_protected' }, 403)
      if (!iAmOwner && t.role === 'admin' && id !== me.id) return json({ ok: false, error: 'owner_only' }, 403)
      if (!iAmOwner && b.role === 'admin' && t.role !== 'admin') return json({ ok: false, error: 'owner_only' }, 403)
      if (id === me.id && (b.role && b.role !== 'admin' || b.is_active === false)) return json({ ok: false, error: 'self_lockout' }, 400)
      const authPatch: Record<string, unknown> = {}
      if (b.email) authPatch.email = String(b.email).trim().toLowerCase()
      if (b.email) authPatch.email_confirm = true
      if (b.password) {
        if (String(b.password).length < 8) return json({ ok: false, error: 'password_short' }, 400)
        authPatch.password = String(b.password)
      }
      if (b.role && ROLES.includes(b.role)) authPatch.app_metadata = { role: b.role }
      if (b.is_active === false) authPatch.ban_duration = '876000h'
      if (b.is_active === true) authPatch.ban_duration = 'none'
      if (Object.keys(authPatch).length) {
        const { error } = await db.auth.admin.updateUserById(id, authPatch as any)
        if (error) return json({ ok: false, error: error.message }, 400)
      }
      const prof: Record<string, unknown> = {}
      for (const k of ['full_name', 'phone', 'lang']) if (b[k] !== undefined) prof[k] = b[k]
      if (b.role && ROLES.includes(b.role)) prof.role = b.role
      if (typeof b.is_active === 'boolean') prof.is_active = b.is_active
      if (b.email) prof.email = String(b.email).trim().toLowerCase()
      if (Object.keys(prof).length) await db.from('profiles').update(prof).eq('id', id)
      if (b.role === 'master') await db.from('masters').upsert({ id }, { onConflict: 'id', ignoreDuplicates: true })
      return json({ ok: true })
    }

    if (b.action === 'invite') {
      const p = await target(String(b.id ?? ''))
      if (!p) return json({ ok: false, error: 'not_found' }, 404)
      const link = await setPasswordLink(db, p.email)
      await db.rpc('enqueue_mail', {
        p_to: p.email, p_template: p.role === 'master' ? 'master_welcome' : 'staff_welcome', p_lang: p.lang,
        p_data: { name: p.full_name, email: p.email, link, role_label: LABEL[p.role] },
      })
      return json({ ok: true })
    }

    if (b.action === 'delete') {
      const id = String(b.id ?? '')
      if (id === me.id) return json({ ok: false, error: 'self_lockout' }, 400)
      const t = await target(id)
      if (!t) return json({ ok: false, error: 'not_found' }, 404)
      if (t.is_owner) return json({ ok: false, error: 'owner_protected' }, 403)
      if (t.role === 'admin' && !iAmOwner) return json({ ok: false, error: 'owner_only' }, 403)

      // "your account has been deleted" — queued before the address is released
      if (t.email && !String(t.email).endsWith('.invalid')) {
        await db.rpc('enqueue_mail', { p_to: t.email, p_template: 'account_deleted', p_lang: t.lang, p_data: { name: t.full_name, email: t.email } })
      }
      const { count } = await db.from('tickets').select('id', { count: 'exact', head: true }).eq('master_id', id)
      const { count: reps } = await db.from('job_reports').select('ticket_id', { count: 'exact', head: true }).eq('master_id', id)
      const { count: handled } = await db.from('tickets').select('id', { count: 'exact', head: true }).eq('handled_by', id)
      if ((count ?? 0) + (reps ?? 0) + (handled ?? 0) > 0) {
        // history (tickets / money) must stay → account is closed: login blocked, e-mail released, hidden in the panel
        const { error } = await db.auth.admin.updateUserById(id, { ban_duration: '876000h', email: `deleted-${id}@users.maksikon.invalid`, email_confirm: true } as any)
        if (error) return json({ ok: false, error: error.message }, 400)
        await db.from('profiles').update({ is_active: false, deleted_at: new Date().toISOString(), email: null, phone: null }).eq('id', id)
        await db.from('masters').update({ is_public: false }).eq('id', id)
        return json({ ok: true, deleted: true, kept_history: true })
      }
      const { error } = await db.auth.admin.deleteUser(id)
      if (error) return json({ ok: false, error: error.message }, 400)
      return json({ ok: true, deleted: true })
    }

    if (b.action === 'delete_ticket') {
      if (!iAmOwner) return json({ ok: false, error: 'owner_only' }, 403)
      const { data: t } = await db.from('tickets').select('id, number, master_id, status, photos, after_photos').eq('id', String(b.id ?? '')).maybeSingle()
      if (!t) return json({ ok: false, error: 'not_found' }, 404)
      const { data: rep } = await db.from('job_reports').select('receipt_path').eq('ticket_id', t.id).maybeSingle()
      // files first (storage rows cannot be removed from SQL)
      if (t.photos?.length) await db.storage.from('ticket-photos').remove(t.photos)
      if (t.after_photos?.length) await db.storage.from('job-photos').remove(t.after_photos)
      if (rep?.receipt_path) await db.storage.from('receipts').remove([rep.receipt_path])
      await db.from('reviews').delete().eq('ticket_id', t.id) // rating recalculated by trigger
      if (rep && t.master_id) {
        const { data: m } = await db.from('masters').select('jobs_done').eq('id', t.master_id).single()
        if (m) await db.from('masters').update({ jobs_done: Math.max(0, m.jobs_done - 1) }).eq('id', t.master_id)
      }
      await db.from('email_outbox').delete().eq('data->>number', t.number).in('status', ['sent', 'skipped', 'failed'])
      const { error } = await db.from('tickets').delete().eq('id', t.id)
      if (error) return json({ ok: false, error: error.message }, 400)
      return json({ ok: true, deleted: t.number })
    }

    return json({ ok: false, error: 'unknown_action' }, 400)
  } catch (e) {
    console.error(e)
    const msg = String((e as Error).message ?? e)
    return json({ ok: false, error: /owner_protected|owner_only/.test(msg) ? msg.match(/owner_\w+/)![0] : msg }, 500)
  }
})
