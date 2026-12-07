// Account management for the panel — admin only.
// actions: create · update · invite · delete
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

  try {
    if (b.action === 'create') {
      const email = String(b.email ?? '').trim().toLowerCase()
      const role = ROLES.includes(b.role) ? b.role : 'master'
      const lang = ['pl', 'en', 'ru'].includes(b.lang) ? b.lang : 'pl'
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
      const { data: p } = await db.from('profiles').select('email, full_name, role, lang').eq('id', b.id).single()
      if (!p) return json({ ok: false, error: 'not_found' }, 404)
      const link = await setPasswordLink(db, p.email)
      await db.rpc('enqueue_mail', {
        p_to: p.email, p_template: p.role === 'master' ? 'master_welcome' : 'staff_welcome', p_lang: p.lang,
        p_data: { name: p.full_name, email: p.email, link, role_label: LABEL[p.role] },
      })
      return json({ ok: true })
    }

    if (b.action === 'delete') {
      if (b.id === me.id) return json({ ok: false, error: 'self_lockout' }, 400)
      const { count } = await db.from('tickets').select('id', { count: 'exact', head: true }).eq('master_id', b.id)
      const { count: reps } = await db.from('job_reports').select('ticket_id', { count: 'exact', head: true }).eq('master_id', b.id)
      if ((count ?? 0) + (reps ?? 0) > 0) {
        await db.auth.admin.updateUserById(b.id, { ban_duration: '876000h' } as any)
        await db.from('profiles').update({ is_active: false }).eq('id', b.id)
        return json({ ok: true, deactivated: true })
      }
      const { error } = await db.auth.admin.deleteUser(b.id)
      if (error) return json({ ok: false, error: error.message }, 400)
      return json({ ok: true, deleted: true })
    }

    return json({ ok: false, error: 'unknown_action' }, 400)
  } catch (e) {
    console.error(e)
    return json({ ok: false, error: String((e as Error).message ?? e) }, 500)
  }
})
