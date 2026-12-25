import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { supabase, supabaseAdmin } from '../../lib/supabase'
import { Table, Thead, Tbody, Th, Td, Tr } from '../../components/ui/Table'
import PageHeader from '../../components/ui/PageHeader'
import ExportButtons from '../../components/ExportButtons'
import Button from '../../components/ui/Button'
import Badge from '../../components/ui/Badge'
import { Edit, Trash2, Plus, Search, Eye, EyeOff, Save, Pencil, ToggleLeft, ToggleRight, Lock, Check } from 'lucide-react'
import CommissionRecipients from '../../components/admin/CommissionRecipients'
import { ENTRY_TYPES } from '../../utils/entryTypes'
import { useAuth } from '../../context/AuthContext'

const APPROVAL_COLORS = {
  pending: 'bg-amber-50 text-amber-700 border border-amber-200',
  approved: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  rejected: 'bg-red-50 text-red-700 border border-red-200',
}

export default function Centers() {
  const { may } = useAuth()
  const [data, setData] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  // 'all' | super center id — kept in the address, so the count on the Super
  // Centers page can open this list already narrowed to that super center.
  const [params, setParams] = useSearchParams()
  const superFilter = params.get('super') || 'all'
  const setSuperFilter = v => setParams(v === 'all' ? {} : { super: v }, { replace: true })
  const [centerFilter, setCenterFilter] = useState('all') // 'all' | center id
  const [visiblePasswords, setVisiblePasswords] = useState({})
  const [editingPassword, setEditingPassword] = useState({})
  const [editingFeeSharing, setEditingFeeSharing] = useState({})
  const [savingField, setSavingField] = useState({})
  // center_id -> [{ id, super_center_id, percent }]
  const [commissions, setCommissions] = useState({})
  const [commErr, setCommErr] = useState('')
  const [commFor, setCommFor] = useState(null)   // centre whose recipients are open
  const navigate = useNavigate()

  useEffect(() => { fetchData() }, [])

  async function fetchData() {
    setLoading(true)
    const { data, error } = await supabase
      .from('centers')
      .select('*, states:state_id(state_name), fee_sharing, commission')
      .in('center_type', ['center', 'super_center'])
      .order('created_at', { ascending: false })
    if (error) console.error('Centers fetch error:', error)
    setData(data || [])
    await fetchCommissions()
    setLoading(false)
  }

  // Who earns commission on each centre. A centre belongs to ONE super centre,
  // but it may have been brought in through two — so who is paid is a list,
  // kept apart from centers.super_center_id.
  async function fetchCommissions() {
    const { data, error } = await supabase
      .from('center_commissions')
      .select('id, center_id, super_center_id, percent')
    // The table arrives with the migration; until it is run, the column simply
    // reads as "not set" rather than breaking the page.
    setCommErr(error ? error.message : '')
    const map = {}
    for (const r of data || []) (map[r.center_id] ||= []).push(r)
    setCommissions(map)
  }

  // Tick / untick one entry type for a centre. Ticking the last remaining one
  // off stores an empty array, which reads as "no restriction" — the same as a
  // centre that was never configured.
  async function toggleEntryType(center, type) {
    const key = `entry_types-${center.id}`
    if (savingField[key]) return
    const current = center.entry_types || []
    const next = current.includes(type) ? current.filter(t => t !== type) : [...current, type]
    setSavingField(prev => ({ ...prev, [key]: true }))
    // .select() so the row actually comes back. Without it an update that
    // matched NOTHING — RLS, a wrong id — returns no error and no data, and the
    // optimistic state change below made it look saved until the next reload.
    const { data: saved, error } = await supabase.from('centers')
      .update({ entry_types: next }).eq('id', center.id)
      .select('id, entry_types')
    setSavingField(prev => ({ ...prev, [key]: false }))
    if (error) {
      alert(/entry_types|column/i.test(error.message || '')
        ? 'This needs a database update — nothing was saved.\n\nPlease run add_center_entry_types.sql in Supabase.'
        : 'Could not save: ' + error.message)
      return
    }
    if (!saved || !saved.length) {
      alert('Nothing was saved — the database accepted the request but changed no row.\n\nThis is usually a permissions rule on the centers table. Please tell the developer.')
      return
    }
    // Taken from what came BACK, not from what was sent.
    setData(prev => prev.map(r => r.id === center.id ? { ...r, entry_types: saved[0].entry_types } : r))
  }

  async function handleDelete(id, name) {
    if (!confirm(`Delete "${name}"? This cannot be undone.`)) return
    const { error } = await supabase.from('centers').delete().eq('id', id)
    if (error) { alert('Delete failed: ' + error.message); return }
    fetchData()
  }

  async function toggleCenterStatus(center) {
    const newStatus = center.status === 'Active' ? 'Inactive' : 'Active'
    await supabase.from('centers').update({ status: newStatus }).eq('id', center.id)
    fetchData()
  }

  async function updateCenterField(id, field, value) {
    setSavingField(prev => ({ ...prev, [`${field}-${id}`]: true }))
    const { error } = await supabase.from('centers').update({ [field]: value }).eq('id', id)
    setSavingField(prev => ({ ...prev, [`${field}-${id}`]: false }))
    if (error) { alert(`Failed to update ${field}: ${error.message}`); return }
    setData(prev => prev.map(r => r.id === id ? { ...r, [field]: value } : r))
    if (field === 'fee_sharing') setEditingFeeSharing(prev => { const n = { ...prev }; delete n[id]; return n })
  }

  // Mark/unmark a center as a Staging (draft) center: students added there are
  // held as drafts and can be transferred to a real center from the Pending list.
  async function toggleStaging(center) {
    const { error } = await supabase.from('centers').update({ is_staging: !center.is_staging }).eq('id', center.id)
    if (error) { alert('Could not update — run the is_staging migration first.\n\n' + error.message); return }
    fetchData()
  }

  async function savePassword(centerId) {
    const newPass = editingPassword[centerId]?.trim()
    if (!newPass) return
    const center = data.find(c => c.id === centerId)
    if (!center?.email) { alert('This center has no email address.'); return }
    if (center.approval_status !== 'approved') {
      alert('Login credentials can only be created after the center is account-verified (approved).')
      return
    }

    const role = 'center'

    // Save password to DB for display
    await supabase.from('centers').update({ generated_password: newPass }).eq('id', centerId)

    // Preferred path — service-role admin API can change an EXISTING user's password.
    if (supabaseAdmin) {
      let userId = null
      try {
        const { data: list } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 })
        userId = list?.users?.find(u => u.email?.toLowerCase() === center.email.toLowerCase())?.id || null
      } catch (_) { /* fall through to create */ }

      if (userId) {
        const { error: updErr } = await supabaseAdmin.auth.admin.updateUserById(userId, {
          password: newPass,
          user_metadata: { role },
        })
        if (updErr) { alert('Password update failed: ' + updErr.message); return }
        await supabase.from('profiles').upsert({ id: userId, role })
        alert(`✓ Password updated! ${center.email} can now log in with the new password.`)
      } else {
        const { data: created, error: cErr } = await supabaseAdmin.auth.admin.createUser({
          email: center.email,
          password: newPass,
          email_confirm: true,
          user_metadata: { role },
        })
        if (cErr) { alert('User create failed: ' + cErr.message); return }
        if (created?.user) await supabase.from('profiles').upsert({ id: created.user.id, role })
        alert(`✓ Account created! ${center.email} can now log in with the password.`)
      }
      setEditingPassword(prev => { const n = { ...prev }; delete n[centerId]; return n })
      fetchData()
      return
    }

    // Fallback (no service key) — signUp can only create NEW users, not change existing passwords.
    const { data: { session: adminSession } } = await supabase.auth.getSession()
    const { data: signUpData, error: signUpErr } = await supabase.auth.signUp({
      email: center.email,
      password: newPass,
      options: { data: { role } }
    })
    if (!signUpErr && signUpData?.user) {
      await supabase.from('profiles').upsert({ id: signUpData.user.id, role })
    }
    if (adminSession?.access_token) {
      await supabase.auth.setSession({
        access_token: adminSession.access_token,
        refresh_token: adminSession.refresh_token,
      })
    }

    if (signUpErr && signUpErr.message.toLowerCase().includes('already registered')) {
      alert(`The password was NOT actually changed — this email is already registered, and an existing user's password can only be changed using the service key.\n\nFor now: Supabase Dashboard → Authentication → Users → "${center.email}" → Reset/Update password.\n\nPermanent fix: add a real VITE_SUPABASE_SERVICE_KEY in .env.`)
    } else if (signUpErr) {
      alert('Error: ' + signUpErr.message)
    } else {
      alert(`✓ Password set! ${center.email} can now log in with the password.`)
    }

    setEditingPassword(prev => { const n = { ...prev }; delete n[centerId]; return n })
    fetchData()
  }

  // The two reference lists that drive the dropdowns.
  const superCenters = data.filter(c => c.center_type === 'super_center')
  const allCenters = data.filter(c => c.center_type === 'center')
  // id -> super center name, to label each center's parent in the table.
  const superNameById = Object.fromEntries(superCenters.map(s => [s.id, s.center_name]))

  // Table always lists regular centers; the dropdowns narrow them down.
  const scoped = allCenters
    .filter(c => superFilter === 'all' ? true : c.super_center_id === superFilter)
    .filter(c => centerFilter === 'all' ? true : c.id === centerFilter)

  const verifiedCount = scoped.filter(c => c.approval_status === 'approved').length
  const unverifiedCount = scoped.length - verifiedCount

  const filtered = scoped
    .filter(c =>
      statusFilter === 'all' ? true :
      statusFilter === 'verified' ? c.approval_status === 'approved' :
      c.approval_status !== 'approved'
    )
    .filter(c =>
      `${c.center_name} ${c.center_code} ${c.contact_person} ${c.phone}`.toLowerCase().includes(search.toLowerCase())
    )

  const subtitle = superFilter !== 'all'
    ? `${scoped.length} center${scoped.length === 1 ? '' : 's'} under ${superNameById[superFilter] || 'this super center'}`
    : `${scoped.length} center${scoped.length === 1 ? '' : 's'}`

  return (
    <div className="p-6">
      <PageHeader
        title="Centers"
        subtitle={subtitle}
        action={may('centers.add') ? { label: <><Plus size={15} /> Add Center</>, onClick: () => navigate('/admin/centers/new') } : undefined}
      >
        <div className="flex gap-1 bg-gray-100 p-1 rounded-xl w-fit">
          {[
            { key: 'all', label: 'All', count: scoped.length },
            { key: 'verified', label: 'Verified', count: verifiedCount },
            { key: 'unverified', label: 'Not Verified', count: unverifiedCount },
          ].map(t => (
            <button
              key={t.key}
              onClick={() => setStatusFilter(t.key)}
              className={`relative px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
                statusFilter === t.key ? 'bg-white text-[#933d18] shadow-sm border border-gray-200' : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              {t.label}
              {t.count > 0 && (
                <span className={`ml-2 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full ${t.key === 'verified' ? 'bg-emerald-500' : t.key === 'unverified' ? 'bg-amber-500' : 'bg-gray-400'}`}>{t.count}</span>
              )}
            </button>
          ))}
        </div>
      </PageHeader>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative max-w-sm flex-1 min-w-[200px]">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/15 bg-white"
            placeholder="Search centers..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        <div className="flex flex-col">
          <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1 ml-1">Super Center</label>
          <select
            value={superFilter}
            onChange={e => { setSuperFilter(e.target.value); setCenterFilter('all'); setStatusFilter('all') }}
            className="py-2.5 px-3 border border-gray-200 rounded-xl text-sm font-semibold text-gray-700 bg-white focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/15 cursor-pointer w-[200px]"
          >
            <option value="all">All Super Centers</option>
            {superCenters.map(s => (
              <option key={s.id} value={s.id}>
                {s.center_name}{s.center_code ? ` (${s.center_code})` : ''}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col">
          <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1 ml-1">Center</label>
          <select
            value={centerFilter}
            onChange={e => { setCenterFilter(e.target.value); setStatusFilter('all') }}
            className="py-2.5 px-3 border border-gray-200 rounded-xl text-sm font-semibold text-gray-700 bg-white focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/15 cursor-pointer w-[200px]"
          >
            <option value="all">All Centers</option>
            {scoped.map(c => (
              <option key={c.id} value={c.id}>
                {c.center_name}{c.center_code ? ` (${c.center_code})` : ''}
              </option>
            ))}
          </select>
        </div>
        {/* The parent super centre shows as a chip inside the name column here,
            so it gets a column of its own in the export. The generated password
            is left out on purpose — see Super Centers. */}
        <ExportButtons className="ml-auto" title="Centers" rows={filtered}
          filename={`centers${statusFilter !== 'all' ? '_' + statusFilter : ''}`}
          meta={[
            ...(search ? [`Search: ${search}`] : []),
            ...(statusFilter !== 'all' ? [`Showing: ${statusFilter === 'verified' ? 'Verified' : 'Not Verified'}`] : []),
          ]}
          columns={[
            { header: 'Center Name', value: c => c.center_name || '' },
            { header: 'Code', value: c => c.center_code || '' },
            { header: 'Super Center', value: c => superNameById[c.super_center_id] || '' },
            { header: 'Application No', value: c => c.application_no || '' },
            { header: 'Login ID', value: c => c.email || '' },
            { header: 'Contact Person', value: c => c.contact_person || '' },
            { header: 'Phone', value: c => c.phone || c.contact_mobile || '' },
            { header: 'State', value: c => c.states?.state_name || '' },
            { header: 'Wallet Balance', value: c => Number(c.virtual_balance || 0),
              pdfValue: c => `₹${Number(c.virtual_balance || 0).toLocaleString('en-IN')}` },
            { header: 'Fee Sharing', value: c => c.fee_sharing != null ? `${Number(c.fee_sharing).toFixed(0)}%` : '' },
            { header: 'Commission', value: c => (commissions[c.id] || []).map(r => `${Number(r.percent)}%`).join(' + ') },
            { header: 'Commission Paid To', value: c => (commissions[c.id] || [])
              .map(r => data.find(s => s.id === r.super_center_id)?.center_name || '').filter(Boolean).join(', ') },
            { header: 'Entry Type', value: c => ((c.entry_types || []).length ? c.entry_types.join(', ') : 'All') },
            { header: 'Approval', value: c => c.approval_status || 'Pending' },
            { header: 'Status', value: c => c.status || 'Pending' },
          ]} />
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20 text-gray-400 text-sm">Loading...</div>
      ) : (
        <Table stickyScroll>
          <Thead>
            <tr>
              <Th>#</Th>
              <Th>Center Name</Th>
              <Th>Code</Th>
              <Th>Application No</Th>
              <Th>Login ID / Password</Th>
              <Th>Contact Person</Th>
              <Th>State</Th>
              <Th>Virtual Balance</Th>
              <Th>Approval</Th>
              <Th>Status</Th>
              <Th>Activate/Deactivate</Th>
              <Th className="min-w-[160px]">Fee Sharing</Th>
              <Th className="min-w-[160px]">Commission</Th>
              <Th>Actions</Th>
              <Th className="min-w-[200px]">Entry Type</Th>
            </tr>
          </Thead>
          <Tbody>
            {filtered.length === 0 ? (
              <Tr><Td colSpan={15} className="text-center text-gray-400 py-12">No centers found</Td></Tr>
            ) : filtered.map((c, i) => (
              <Tr key={c.id}>
                <Td className="text-gray-400 text-xs w-10">{i + 1}</Td>
                <Td>
                  <p className="font-semibold text-gray-900">{c.center_name}</p>
                  {c.super_center_id && superNameById[c.super_center_id] && (
                    <span className="inline-block text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-purple-50 text-purple-600 border border-purple-100 mt-0.5">
                      {superNameById[c.super_center_id]}
                    </span>
                  )}
                  {c.email && <p className="text-xs text-gray-400 mt-0.5">{c.email}</p>}
                </Td>
                <Td className="text-gray-500 font-mono text-xs">{c.center_code || '—'}</Td>
                <Td className="text-gray-500 font-mono text-xs">{c.application_no || '—'}</Td>
                <Td>
                  <p className="text-xs text-gray-600 font-mono mb-1">{c.email || '—'}</p>
                  {c.approval_status !== 'approved' ? (
                    <span className="inline-flex items-center gap-1 text-[11px] text-amber-600 bg-amber-50 border border-amber-100 rounded-lg px-2 py-0.5">
                      <Lock size={10} /> Available after account verification
                    </span>
                  ) : editingPassword.hasOwnProperty(c.id) ? (
                    <div className="flex items-center gap-1">
                      <input
                        autoFocus
                        type="text"
                        value={editingPassword[c.id]}
                        onChange={e => setEditingPassword(prev => ({ ...prev, [c.id]: e.target.value }))}
                        onKeyDown={e => { if (e.key === 'Enter') savePassword(c.id); if (e.key === 'Escape') setEditingPassword(prev => { const n = { ...prev }; delete n[c.id]; return n }) }}
                        className="border border-[#933d18]/40 rounded-lg px-2 py-1 text-xs w-28 focus:outline-none focus:border-[#933d18]"
                        placeholder="New password"
                      />
                      <button onClick={() => savePassword(c.id)} className="text-emerald-600 hover:text-emerald-700">
                        <Save size={13} />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-xs text-gray-800">
                        {c.generated_password
                          ? (visiblePasswords[c.id] ? c.generated_password : '••••••••')
                          : <span className="text-gray-300 text-xs">not set</span>}
                      </span>
                      {c.generated_password && (
                        <button onClick={() => setVisiblePasswords(prev => ({ ...prev, [c.id]: !prev[c.id] }))} className="text-gray-400 hover:text-[#933d18] transition-colors">
                          {visiblePasswords[c.id] ? <EyeOff size={12} /> : <Eye size={12} />}
                        </button>
                      )}
                      {may('centers.edit') && (
                      <button
                        onClick={() => setEditingPassword(prev => ({ ...prev, [c.id]: c.generated_password || '' }))}
                        className="text-gray-300 hover:text-[#933d18] transition-colors"
                        title="Set / Edit password"
                      >
                        <Pencil size={12} />
                      </button>
                      )}
                    </div>
                  )}
                </Td>
                <Td className="text-gray-500">{c.contact_person || '—'}</Td>
                <Td className="text-gray-500 text-xs">{c.states?.state_name || '—'}</Td>
                <Td>
                  <span className="font-semibold text-emerald-700">
                    ₹{Number(c.virtual_balance || 0).toLocaleString()}
                  </span>
                </Td>
                <Td>
                  <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full capitalize ${APPROVAL_COLORS[c.approval_status] || APPROVAL_COLORS.pending}`}>
                    {c.approval_status || 'Pending'}
                  </span>
                </Td>
                <Td><Badge status={c.status?.toLowerCase()}>{c.status || 'Pending'}</Badge></Td>
                <Td>
                  {c.approval_status === 'approved' ? may('centers.status') && (
                    <button
                      onClick={() => toggleCenterStatus(c)}
                      className={`flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-xl transition-all ${
                        c.status === 'Active'
                          ? 'bg-red-50 text-red-600 hover:bg-red-100'
                          : 'bg-emerald-50 text-emerald-600 hover:bg-emerald-100'
                      }`}
                    >
                      {c.status === 'Active' ? <><ToggleRight size={14} /> Deactivate</> : <><ToggleLeft size={14} /> Activate</>}
                    </button>
                  ) : (
                    <span className="text-gray-300 text-xs">—</span>
                  )}
                </Td>
                <Td>
                  {/* `!== undefined`, not truthiness: the column defaults to 0,
                      and 0 is falsy — so clicking a 0% cell opened an editor
                      that closed on the same render and nothing was editable. */}
                  {editingFeeSharing[c.id] !== undefined ? (
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        autoFocus
                        value={editingFeeSharing[c.id]}
                        onChange={e => setEditingFeeSharing(prev => ({ ...prev, [c.id]: e.target.value }))}
                        onKeyDown={e => { if (e.key === 'Enter') updateCenterField(c.id, 'fee_sharing', Number(editingFeeSharing[c.id]) || 0); if (e.key === 'Escape') setEditingFeeSharing(prev => { const n = { ...prev }; delete n[c.id]; return n }) }}
                        onBlur={() => updateCenterField(c.id, 'fee_sharing', Number(editingFeeSharing[c.id]) || 0)}
                        className="border border-gray-200 rounded-lg px-2 py-0.5 text-xs w-16 text-right focus:outline-none focus:border-[#933d18]"
                        placeholder="%"
                      />
                      {savingField[`fee_sharing-${c.id}`] ? <span className="text-[10px] text-gray-400">…</span> : <Check size={12} className="text-emerald-600" />}
                    </div>
                  ) : (
                    <button onClick={() => setEditingFeeSharing(prev => ({ ...prev, [c.id]: c.fee_sharing ?? '' }))} disabled={!may('centers.edit')} className="flex items-center gap-1 hover:bg-gray-50 rounded px-1 -mx-1 py-0.5 transition-colors group">
                      <span className="text-xs font-medium text-gray-700">
                        {c.fee_sharing != null ? `${Number(c.fee_sharing).toFixed(0)}%` : <span className="text-gray-300">not set</span>}
                      </span>
                      <Pencil size={10} className="text-gray-300 group-hover:text-[#933d18] opacity-0 group-hover:opacity-100 transition-opacity" />
                    </button>
                  )}
                </Td>
                {/* Commission is a LIST now — a centre sits under one super
                    centre but may pay two — so the cell opens the recipients
                    instead of editing one number in place. */}
                <Td>
                  <button onClick={() => setCommFor(c)}
                    className="flex items-center gap-1 hover:bg-gray-50 rounded px-1 -mx-1 py-0.5 transition-colors group text-left">
                    <span className="text-xs font-medium text-gray-700">
                      {(commissions[c.id] || []).length === 0
                        ? <span className="text-gray-300">not set</span>
                        : (commissions[c.id] || []).map(r => `${Number(r.percent)}%`).join(' + ')}
                    </span>
                    {(commissions[c.id] || []).length > 1 && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[#933d18]/10 text-[#933d18]">
                        {commissions[c.id].length}
                      </span>
                    )}
                    <Pencil size={10} className="text-gray-300 group-hover:text-[#933d18] opacity-0 group-hover:opacity-100 transition-opacity" />
                  </button>
                </Td>
                <Td>
                  <div className="flex gap-1 items-center">
                    {may('centers.edit') && c.center_type === 'center' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => toggleStaging(c)}
                        title={c.is_staging ? 'Staging center — click to unset' : 'Mark as Staging (draft) center'}
                      >
                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${c.is_staging ? 'bg-[#933d18] text-white' : 'bg-gray-100 text-gray-500'}`}>
                          {c.is_staging ? 'Staging ✓' : 'Staging'}
                        </span>
                      </Button>
                    )}
                    {may('centers.edit') && (
                    <Button size="sm" variant="ghost" onClick={() => navigate(`/admin/centers/edit/${c.id}`)}>
                      <Edit size={14} />
                    </Button>
                    )}
                    {may('centers.delete') && (
                    <Button size="sm" variant="ghost" onClick={() => handleDelete(c.id, c.center_name)}>
                      <Trash2 size={14} className="text-red-500" />
                    </Button>
                    )}
                  </div>
                </Td>
                {/* Which entry types this centre may admit under. Nothing ticked
                    means no restriction — the dropdown keeps all three — rather
                    than a centre that cannot admit anyone. */}
                <Td>
                  <div className="flex flex-wrap gap-1">
                    {ENTRY_TYPES.map(t => {
                      const on = (c.entry_types || []).includes(t)
                      const none = !(c.entry_types || []).length
                      return (
                        <button key={t} onClick={() => toggleEntryType(c, t)}
                          disabled={savingField[`entry_types-${c.id}`] || !may('centers.edit')}
                          title={none ? 'No restriction — all entry types allowed' : on ? `${t} allowed — click to remove` : `Click to allow ${t}`}
                          className={`text-[10px] font-bold px-2 py-1 rounded-full border transition-colors disabled:opacity-40 ${
                            on ? 'bg-[#933d18] text-white border-[#933d18]'
                               : none ? 'bg-gray-50 text-gray-400 border-dashed border-gray-300'
                               : 'bg-white text-gray-400 border-gray-200 hover:border-[#933d18]'}`}>
                          {t}
                        </button>
                      )
                    })}
                  </div>
                  {!(c.entry_types || []).length && (
                    <span className="block text-[10px] text-gray-400 mt-1">All allowed</span>
                  )}
                </Td>
              </Tr>
            ))}
          </Tbody>
        </Table>
      )}

      {commErr && (
        <div className="mt-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-4 py-2.5 text-sm">
          Commission recipients could not be read: {commErr} — run <strong>add_commission_recipients.sql</strong> in Supabase.
        </div>
      )}

      {commFor && (
        <CommissionRecipients
          center={commFor}
          superCenters={data.filter(c => c.center_type === 'super_center')}
          rows={commissions[commFor.id] || []}
          onClose={() => setCommFor(null)}
          onSaved={fetchCommissions}
        />
      )}
    </div>
  )
}
