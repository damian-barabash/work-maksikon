import { callFn } from './supabase'
import { errKey } from './errors'
import type { TFn } from './i18n'
import type { useConfirm } from '../ui/Confirm'

/** confirm + `users {action:'delete'}` (the person gets an "account deleted" e-mail). Returns true when deleted. */
export async function deleteUser(id: string, name: string, h: {
  confirm: ReturnType<typeof useConfirm>; t: TFn; setBusy?: (v: string | null) => void; toastErr: (m: string) => void
}) {
  if (!(await h.confirm({ title: h.t('st.deleteUserTitle', { name }), text: h.t('st.deleteUserText', { name }), danger: true, confirm: h.t('st.deleteUser') }))) return false
  h.setBusy?.(id)
  try { await callFn('users', { action: 'delete', id }); return true }
  catch (e) { h.toastErr(h.t(errKey(e))); return false }
  finally { h.setBusy?.(null) }
}

