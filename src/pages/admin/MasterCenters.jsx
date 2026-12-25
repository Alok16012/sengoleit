import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { Table, Thead, Tbody, Th, Td, Tr } from '../../components/ui/Table'
import PageHeader from '../../components/ui/PageHeader'
import Modal from '../../components/ui/Modal'
import Button from '../../components/ui/Button'
import Badge from '../../components/ui/Badge'
import ActionMenu from '../../components/ui/ActionMenu'
import { makePassword, callUsersFn } from '../../utils/adminUsers'
import { Plus, Search, Edit, KeyRound, Power, PowerOff, Trash2, RefreshCw, CheckCircle, Building2 } from 'lucide-react'

const inputCls = 'w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#933d18]/20 focus:border-[#933d18]'
const labelCls = 'block text-[11px] font-semibold text-gray-500 mb-1'

// A Master Center sits above the super centers: a name, a login, and the super
// centers under it. Their centers come with them (add_master_centers.sql).
export default function MasterCenters() {
  const { may } = useAuth()
  const manage = may('master_centers.manage')
  const [data, setData] = useState({ masters: [], supers: [], centers: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [form, setForm] = useState(null)     // add / edit: { id?, name, email, phone, password, supers: Set }
  const [pw, setPw] = useState(null)         // { master, password }
  const [done, setDone] = useState(null)     // the login to hand over: { title, email, password }
  const [viewing, setViewing] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => { load() }, [])

  async function load() {
    const { data: d, error: e } = await supabase.rpc('master_centers_overview')
    setError(e ? (/master_centers_overview|schema cache/i.test(e.message) ? 'Run add_master_centers.sql in Supabase first.' : e.message) : '')
    if (d) setData(d)
    setLoading(false)
  }

  const masterName = useMemo(() => Object.fromEntries(data.masters.map(m => [m.id, m.name])), [data.masters])
  const under = id => {
    const supers = data.supers.filter(s => s.master_id === id)
    const ids = new Set(supers.map(s => s.id))
    const centers = data.centers.filter(c => ids.has(c.super_id))
    return { supers, centers, students: centers.reduce((n, c) => n + c.students, 0) }
  }
  const centersOf = superId => data.centers.filter(c => c.super_id === superId)

  const q = search.trim().toLowerCase()
  const rows = data.masters.filter(m => !q || `${m.name} ${m.email} ${m.phone || ''} ${under(m.id).supers.map(s => s.name).join(' ')}`.toLowerCase().includes(q))

  async function run(fn) {
    setBusy(true)
    try { await fn() } catch (e) { alert(e.message || String(e)) }
    setBusy(false)
  }

  const save = () => run(async () => {
    const f = form
    if (!f.name.trim()) throw new Error('Enter the name.')
    if (!f.email.trim()) throw new Error('Enter the e-mail.')
    if (!f.id && f.password.length < 8) throw new Error('The password must be at least 8 characters.')
    const body = { name: f.name.trim(), email: f.email.trim(), phone: f.phone.trim() }
    const id = f.id
      ? (await callUsersFn({ action: 'master_update', id: f.id, ...body }), f.id)
      : (await callUsersFn({ action: 'master_create', password: f.password, ...body })).id
    const { error: e } = await supabase.rpc('set_master_supers', { p_master: id, p_supers: [...f.supers] })
    setForm(null)
    if (!f.id) setDone({ title: 'Master Center Created', email: body.email.toLowerCase(), password: f.password })
    await load()
    if (e) throw new Error('The Master Center is saved, but its super centers were not: ' + e.message + '\n\nOpen Edit and choose them again.')
  })

  const savePassword = () => run(async () => {
    if (pw.password.length < 8) throw new Error('The password must be at least 8 characters.')
    await callUsersFn({ action: 'master_set_password', id: pw.master.id, password: pw.password })
    setDone({ title: 'Password Changed', email: pw.master.email, password: pw.password })
    setPw(null)
  })

  function setActive(m, active) {
    if (!active && !confirm(`Deactivate ${m.name}?\n\nThis login will not be able to sign in until activated again. Its super centers and centers are not affected.`)) return
    run(async () => { await callUsersFn({ action: 'master_set_active', id: m.id, active }); await load() })
  }

  function remove(m) {
    if (!confirm(`Delete the Master Center "${m.name}" and its login ${m.email}?\n\nThis cannot be undone. Its super centers and centers stay as they are, only without a Master Center.`)) return
    run(async () => { await callUsersFn({ action: 'master_delete', id: m.id }); await load() })
  }

  const openAdd = () => setForm({ name: '', email: '', phone: '', password: makePassword(), supers: new Set() })
  const openEdit = m => setForm({ id: m.id, name: m.name, email: m.email, phone: m.phone || '', supers: new Set(under(m.id).supers.map(s => s.id)) })
  const toggleSuper = id => setForm(f => {
    const supers = new Set(f.supers)
    if (!supers.delete(id)) supers.add(id)
    return { ...f, supers }
  })

  const view = viewing && under(viewing.id)

  return (
    <div className="p-6">
      <PageHeader title="Master Centers" subtitle={`${data.masters.length} master centers`}
        action={manage ? { label: <><Plus size={15} /> Add Master Center</>, onClick: openAdd } : undefined}>
        <div className="relative max-w-sm flex-1 min-w-[220px]">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search master centers..."
            className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-[#933d18] bg-white" />
        </div>
      </PageHeader>

      {error && <div className="bg-red-50 border border-red-200 rounded-xl p-4 mb-4 text-sm text-red-700">{error}</div>}

      {loading ? (
        <div className="flex items-center justify-center py-20 text-gray-400 text-sm">Loading...</div>
      ) : (
        <Table>
          <Thead>
            <tr>
              <Th>#</Th><Th>Master Center</Th><Th>Login ID</Th><Th>Mobile</Th><Th>Super Centers</Th>
              <Th>Centers</Th><Th>Students</Th><Th>Status</Th><Th>Actions</Th>
            </tr>
          </Thead>
          <Tbody>
            {rows.length === 0 ? (
              <Tr><Td colSpan={9} className="text-center text-gray-400 py-12">{q ? 'Nothing matches the search.' : 'No Master Center yet. Add one and choose its super centers.'}</Td></Tr>
            ) : rows.map((m, i) => {
              const u = under(m.id)
              return (
                <Tr key={m.id}>
                  <Td className="text-gray-400 text-xs w-10">{i + 1}</Td>
                  <Td className="font-semibold text-gray-900">{m.name}</Td>
                  <Td className="font-mono text-xs text-gray-600">{m.email}</Td>
                  <Td className="text-gray-500">{m.phone || '—'}</Td>
                  <Td>
                    <button type="button" onClick={() => setViewing(m)} title="See its super centers and centers"
                      className="text-xs font-bold px-2.5 py-1 rounded-full bg-purple-50 text-purple-700 hover:bg-purple-100">{u.supers.length}</button>
                  </Td>
                  <Td>
                    <button type="button" onClick={() => setViewing(m)} title="See its super centers and centers"
                      className="text-xs font-bold px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 hover:bg-blue-100">{u.centers.length}</button>
                  </Td>
                  <Td className="text-gray-700 font-semibold">{u.students}</Td>
                  <Td><Badge status={m.is_active ? 'active' : 'inactive'}>{m.is_active ? 'Active' : 'Inactive'}</Badge></Td>
                  <Td>
                    <ActionMenu items={[
                      { label: 'View Centers', icon: <Building2 size={14} />, onClick: () => setViewing(m) },
                      manage && { label: 'Edit', icon: <Edit size={14} />, onClick: () => openEdit(m) },
                      manage && { label: 'Set Password', icon: <KeyRound size={14} />, onClick: () => setPw({ master: m, password: makePassword() }) },
                      manage && (m.is_active
                        ? { label: 'Deactivate', icon: <PowerOff size={14} />, onClick: () => setActive(m, false) }
                        : { label: 'Activate', icon: <Power size={14} className="text-emerald-600" />, onClick: () => setActive(m, true) }),
                      manage && { label: 'Delete', icon: <Trash2 size={14} />, tone: 'danger', onClick: () => remove(m) },
                    ]} />
                  </Td>
                </Tr>
              )
            })}
          </Tbody>
        </Table>
      )}

      <Modal isOpen={!!form} onClose={() => !busy && setForm(null)} title={form?.id ? 'Edit Master Center' : 'Add Master Center'} allowMaximize={false}>
        {form && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={labelCls}>Name *</label>
                <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} className={inputCls} />
              </div>
              <div>
                <label className={labelCls}>Mobile</label>
                <input value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} className={inputCls} inputMode="tel" />
              </div>
            </div>
            <div className={form.id ? '' : 'grid grid-cols-2 gap-4'}>
              <div>
                <label className={labelCls}>E-mail (Login ID) *</label>
                <input type="email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} className={inputCls} autoComplete="off" />
              </div>
              {!form.id && (
                <div>
                  <label className={labelCls}>Password *</label>
                  <PasswordInput value={form.password} onChange={password => setForm(f => ({ ...f, password }))} />
                </div>
              )}
            </div>
            <div>
              <label className={labelCls}>Super Centers under it — their centers come along ({form.supers.size} chosen)</label>
              <div className="border border-gray-200 rounded-xl divide-y divide-gray-100 max-h-64 overflow-y-auto">
                {data.supers.map(s => {
                  const other = s.master_id && s.master_id !== form.id ? masterName[s.master_id] : ''
                  return (
                    <label key={s.id} className="flex items-center gap-3 px-3 py-2.5 text-sm cursor-pointer hover:bg-gray-50">
                      <input type="checkbox" checked={form.supers.has(s.id)} onChange={() => toggleSuper(s.id)} className="w-4 h-4 accent-[#933d18]" />
                      <span className="flex-1 min-w-0">
                        <span className="font-semibold text-gray-800">{s.name}</span> <span className="text-xs text-gray-400 font-mono">{s.code}</span>
                        {other && <span className="block text-[11px] text-amber-700">Now under {other}{form.supers.has(s.id) ? ' — will move here' : ''}</span>}
                      </span>
                      <span className="text-xs text-gray-500 shrink-0">{centersOf(s.id).length} centers</span>
                    </label>
                  )
                })}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setForm(null)} disabled={busy}>Cancel</Button>
              <Button onClick={save} disabled={busy}>{busy ? 'Saving…' : form.id ? 'Save' : 'Create Master Center'}</Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal isOpen={!!pw} onClose={() => !busy && setPw(null)} title="Set New Password" size="sm" allowMaximize={false}>
        {pw && (
          <div className="space-y-4">
            <p className="text-sm text-gray-600">{pw.master.name} — {pw.master.email}</p>
            <PasswordInput value={pw.password} onChange={password => setPw(p => ({ ...p, password }))} />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setPw(null)} disabled={busy}>Cancel</Button>
              <Button onClick={savePassword} disabled={busy}>{busy ? 'Saving…' : 'Set Password'}</Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal isOpen={!!done} onClose={() => setDone(null)} title={done?.title} size="sm" allowMaximize={false}>
        {done && (
          <div className="space-y-4">
            <p className="flex items-center gap-2 text-emerald-700 text-sm font-semibold"><CheckCircle size={18} /> Give this login to the Master Center</p>
            <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 space-y-1 text-sm break-all">
              <p><span className="text-gray-500">Login ID:</span> <span className="font-semibold select-all">{done.email}</span></p>
              <p><span className="text-gray-500">Password:</span> <span className="font-mono font-semibold select-all">{done.password}</span></p>
            </div>
            <p className="text-xs text-gray-500">Note it now. The password is not stored, so it cannot be shown again; Set Password makes a new one.</p>
            <div className="flex justify-end"><Button onClick={() => setDone(null)}>Done</Button></div>
          </div>
        )}
      </Modal>

      <Modal isOpen={!!viewing} onClose={() => setViewing(null)} title={viewing?.name} size="lg">
        {view && (view.supers.length === 0 ? (
          <p className="text-sm text-gray-400 text-center py-6">No super centers under it yet. Use Edit to choose them.</p>
        ) : (
          <div className="space-y-4">
            {view.supers.map(s => (
              <div key={s.id} className="border border-gray-200 rounded-xl overflow-hidden">
                <div className="flex items-center justify-between px-4 py-2.5 bg-purple-50/60">
                  <p className="text-sm font-bold text-purple-800">{s.name} <span className="text-xs font-mono font-normal text-purple-500">{s.code}</span></p>
                  <span className="text-xs font-semibold text-purple-700">{centersOf(s.id).length} centers</span>
                </div>
                <div className="divide-y divide-gray-100">
                  {centersOf(s.id).map(c => (
                    <div key={c.id} className="flex items-center justify-between px-4 py-2 text-sm">
                      <span className="text-gray-800">{c.name} <span className="text-xs font-mono text-gray-400">{c.code}</span></span>
                      <span className="text-xs text-gray-500 shrink-0">{c.students} students</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ))}
      </Modal>
    </div>
  )
}

function PasswordInput({ value, onChange }) {
  return (
    <div className="relative">
      <input value={value} onChange={e => onChange(e.target.value)} className={`${inputCls} font-mono pr-10`} autoComplete="new-password" />
      <button type="button" onClick={() => onChange(makePassword())} title="Generate another"
        className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700"><RefreshCw size={15} /></button>
    </div>
  )
}
