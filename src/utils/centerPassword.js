import { supabase } from '../lib/supabase'

// Set the password of a center's or super center's login. An existing login is
// changed by the database (add_center_password_reset.sql) — the site's public
// key cannot. An email without a login yet gets one here.
//
// The password shown on the Centers list is stored only once it really works.
// Returns { error } or { created }.
export async function setCenterPassword(center, password) {
  const { data, error } = await supabase.rpc('admin_set_center_password', { p_center: center.id, p_password: password })
  if (error) {
    return { error: /PGRST202|42883|schema cache/i.test(`${error.code} ${error.message}`)
      ? 'This needs a database update — run add_center_password_reset.sql in Supabase → SQL Editor.' : error.message }
  }
  if (data !== 'no_login') return { created: false }

  // signUp signs the browser in as the new login, so the office's own session
  // is put back straight after.
  const { data: { session } } = await supabase.auth.getSession()
  const role = center.center_type === 'super_center' ? 'super_center' : 'center'
  const { data: made, error: signUpErr } = await supabase.auth.signUp({ email: center.email, password, options: { data: { role } } })
  if (session?.access_token) {
    await supabase.auth.setSession({ access_token: session.access_token, refresh_token: session.refresh_token })
  }
  if (signUpErr) return { error: signUpErr.message }
  if (made?.user) await supabase.from('profiles').upsert({ id: made.user.id, role })
  const { error: saveErr } = await supabase.from('centers').update({ generated_password: password }).eq('id', center.id)
  if (saveErr) return { error: `The login was created, but the password could not be stored for display: ${saveErr.message}` }
  return { created: true }
}
