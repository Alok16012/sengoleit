import { supabase } from '../lib/supabase'

// Logins are made and changed by the admin-users Edge Function, which holds the
// service key. Used by User Management and Master Centers.

// A readable random password (no 0/O, 1/l/I) for the admin to hand over.
export function makePassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
  const a = new Uint32Array(10)
  crypto.getRandomValues(a)
  return Array.from(a, n => chars[n % chars.length]).join('')
}

// The Edge Function's own error message, not supabase-js's generic one.
export async function callUsersFn(body) {
  const { data, error } = await supabase.functions.invoke('admin-users', { body })
  if (error) {
    let msg = error.message
    try { const j = await error.context?.json?.(); if (j?.error) msg = j.error } catch { /* not JSON */ }
    if (/Failed to send|not found|404/i.test(msg)) msg = 'The admin-users function is not deployed yet.'
    throw new Error(msg)
  }
  if (data?.error) throw new Error(data.error)
  return data
}
