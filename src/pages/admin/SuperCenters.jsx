import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase, supabaseAdmin } from '../../lib/supabase'
import { Table, Thead, Tbody, Th, Td, Tr } from '../../components/ui/Table'
import PageHeader from '../../components/ui/PageHeader'
import ExportButtons from '../../components/ExportButtons'
import Button from '../../components/ui/Button'
import Badge from '../../components/ui/Badge'
import { Edit, Trash2, Plus, Search, Eye, EyeOff, Save, Pencil, ToggleLeft, ToggleRight, Check } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import DateRange from '../../components/ui/DateRange'
import { inDateRange, dateRangeText } from '../../utils/dateRange'
import { fetchAllRows } from '../../utils/fetchAllRows'

const APPROVAL_COLORS = {
  pending: 'bg-amber-50 text-amber-700 border border-amber-200',
  approved: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  rejected: 'bg-red-50 text-red-700 border border-red-200',
}

export default function SuperCenters() {
  const { may } = useAuth()
  const [data, setData] = useState([])
  const [centerCount, setCenterCount] = useState({})   // super center id -> how many centers
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [added, setAdded] = useState({ from: '', to: '' })   // when the super centre was added
  const [visiblePasswords, setVisiblePasswords] = useState({})
  const [editingPassword, setEditingPassword] = useState({})
  const [editingFeeSharing, setEditingFeeSharing] = useState({})
  const [savingField, setSavingField] = useState({})
  const navigate = useNavigate()

  useEffect(() => { fetchData() }, [])

  async function fetchData() {
    setLoading(true)
    const [{ data, error }, kids] = await Promise.all([
      supabase.from('centers')
        .select('*, states:state_id(state_name), fee_sharing, commission')
        .eq('center_type', 'super_center')
        .order('created_at', { ascending: false }),
      fetchAllRows(() => supabase.from('centers')
        .select('id, super_center_id').eq('center_type', 'center').order('id')),
    ])
    if (error) console.error('SuperCenters fetch error:', error)
    const n = {}
    for (const c of kids.data || []) if (c.super_center_id) n[c.super_center_id] = (n[c.super_center_id] || 0) + 1
    setCenterCount(kids.error ? null : n)
    setData(data || [])
    setLoading(false)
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

  // Student Entry: on, and this super center may add students from its own
  // login. Needs add_super_center_student_entry.sql.
  async function toggleStudentEntry(c) {
    const { data: saved, error } = await supabase.from('centers').update({ student_entry: !c.student_entry }).eq('id', c.id).select('id, student_entry')
    if (error || !saved?.length) {
      alert(/student_entry/.test(error?.message || '') && /column|schema cache/i.test(error.message)
        ? 'Student Entry needs a database update — run add_super_center_student_entry.sql in Supabase → SQL Editor.'
        : 'Could not change Student Entry: ' + (error?.message || 'your login may not change this.'))
      return
    }
    setData(prev => prev.map(r => (r.id === c.id ? { ...r, student_entry: saved[0].student_entry } : r)))
  }

  async function updateCenterField(id, field, value) {
    setSavingField(prev => ({ ...prev, [`${field}-${id}`]: true }))
    const { error } = await supabase.from('centers').update({ [field]: value }).eq('id', id)
    setSavingField(prev => ({ ...prev, [`${field}-${id}`]: false }))
    if (error) { alert(`Failed to update ${field}: ${error.message}`); return }
    setData(prev => prev.map(r => r.id === id ? { ...r, [field]: value } : r))
    if (field === 'fee_sharing') setEditingFeeSharing(prev => { const n = { ...prev }; delete n[id]; return n })
  }

  async function savePassword(centerId) {
    const newPass = editingPassword[centerId]?.trim()
    if (!newPass) return
    const center = data.find(c => c.id === centerId)
    if (!center?.email) { alert('This super center has no email address.'); return }

    const role = 'super_center'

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

  const scoped = data.filter(c => inDateRange(c.created_at, added))
  const verifiedCount = scoped.filter(c => c.approval_status === 'approved').length
  const unverifiedCount = scoped.length - verifiedCount

  const filtered = scoped
    .filter(c =>
      statusFilter === 'all' ? true :
      statusFilter === 'verified' ? c.approval_status === 'approved' :
      c.approval_status !== 'approved'
    )
    .filter(c =>
      `${c.center_name} ${c.center_code} ${c.contact_person} ${c.staff_name || ''} ${c.phone}`.toLowerCase().includes(search.toLowerCase())
    )

  return (
    <div className="p-6">
      <PageHeader
        title="Super Centers"
        subtitle={`${scoped.length} super centers`}
        action={may('super_centers.add') ? { label: <><Plus size={15} /> Add Super Center</>, onClick: () => navigate('/admin/super-centers/new') } : undefined}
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
        <div className="relative max-w-sm flex-1 min-w-[220px]">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/15 bg-white"
            placeholder="Search super centers..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        <DateRange label="Added From" value={added} onChange={setAdded} />
        {/* The login e-mail goes out; the generated password deliberately does
            not — an exported file is passed around far more freely than this
            screen, and nothing here needs the password to be readable. */}
        <ExportButtons className="ml-auto" title="Super Centers" rows={filtered}
          filename={`super-centers${statusFilter !== 'all' ? '_' + statusFilter : ''}`}
          meta={[
            ...(search ? [`Search: ${search}`] : []),
            ...dateRangeText('Added', added),
            ...(statusFilter !== 'all' ? [`Showing: ${statusFilter === 'verified' ? 'Verified' : 'Not Verified'}`] : []),
          ]}
          columns={[
            { header: 'Super Center Name', value: c => c.center_name || '' },
            { header: 'Code', value: c => c.center_code || '' },
            { header: 'Centers', value: c => centerCount ? centerCount[c.id] || 0 : '' },
            { header: 'Login ID', value: c => c.email || '' },
            { header: 'Contact Person', value: c => c.contact_person || '' },
            { header: 'Staff Name', value: c => c.staff_name || '' },
            { header: 'Phone', value: c => c.phone || c.contact_mobile || '' },
            { header: 'State', value: c => c.states?.state_name || '' },
            { header: 'Wallet Balance', value: c => Number(c.virtual_balance || 0),
              pdfValue: c => `₹${Number(c.virtual_balance || 0).toLocaleString('en-IN')}` },
            { header: 'Approval', value: c => c.approval_status || 'Pending' },
            { header: 'Status', value: c => c.status || 'Pending' },
            { header: 'Student Entry', value: c => (c.student_entry ? 'On' : 'Off') },
          ]} />
      </PageHeader>

      {loading ? (
        <div className="flex items-center justify-center py-20 text-gray-400 text-sm">Loading...</div>
      ) : (
        <Table stickyScroll>
          <Thead>
            <tr>
              <Th>#</Th>
              <Th>Super Center Name</Th>
              <Th>Code</Th>
              <Th>Centers</Th>
              <Th>Login ID / Password</Th>
              <Th>Contact Person</Th>
              <Th>Staff Name</Th>
              <Th>State</Th>
              <Th>Virtual Balance</Th>
              <Th>Approval</Th>
              <Th>Status</Th>
              <Th>Activate/Deactivate</Th>
              <Th>Student Entry</Th>
              <Th>Fee Sharing</Th>
              {/* No Commission column here. A rate is always a PAIR — this super
                  centre earns X% on THAT centre — so it cannot be one number on
                  a super centre. This cell wrote centers.commission, which no
                  commission calculation reads, so editing it did nothing at all
                  while looking like it saved. Set the rate on the centre:
                  Centers → Commission. */}
              <Th>Actions</Th>
            </tr>
          </Thead>
          <Tbody>
            {filtered.length === 0 ? (
              <Tr><Td colSpan={15} className="text-center text-gray-400 py-12">No super centers found</Td></Tr>
            ) : filtered.map((c, i) => (
              <Tr key={c.id}>
                <Td className="text-gray-400 text-xs w-10">{i + 1}</Td>
                <Td>
                  <p className="font-semibold text-gray-900">{c.center_name}</p>
                  {c.email && <p className="text-xs text-gray-400 mt-0.5">{c.email}</p>}
                </Td>
                <Td className="text-gray-500 font-mono text-xs">{c.center_code || '—'}</Td>
                <Td>
                  {!centerCount ? '—' : centerCount[c.id] && may('centers.view') ? (
                    <button onClick={() => navigate(`/admin/centers?super=${c.id}`)} title="See these centers"
                      className="text-xs font-bold px-2.5 py-1 rounded-full bg-purple-50 text-purple-600 border border-purple-100 hover:bg-purple-100 transition-colors">
                      {centerCount[c.id]}
                    </button>
                  ) : <span className="text-xs font-bold px-2.5 text-gray-500">{centerCount[c.id] || 0}</span>}
                </Td>
                <Td>
                  <p className="text-xs text-gray-600 font-mono mb-1">{c.email || '—'}</p>
                  {editingPassword.hasOwnProperty(c.id) ? (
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
                      {may('super_centers.edit') && (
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
                <Td className="text-gray-500">{c.staff_name || '—'}</Td>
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
                  {c.approval_status === 'approved' ? may('super_centers.status') && (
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
                  {c.approval_status === 'approved' ? (
                    <button onClick={() => toggleStudentEntry(c)} disabled={!may('super_centers.status')}
                      title={c.student_entry ? 'This super center can add students. Click to stop it.' : 'Let this super center add students from its own login'}
                      className={`flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-xl transition-all ${
                        c.student_entry ? 'bg-red-50 text-red-600 enabled:hover:bg-red-100' : 'bg-emerald-50 text-emerald-600 enabled:hover:bg-emerald-100'}`}>
                      {c.student_entry ? <><ToggleRight size={14} /> Deactivate</> : <><ToggleLeft size={14} /> Activate</>}
                    </button>
                  ) : <span className="text-gray-300 text-xs">—</span>}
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
                    <button onClick={() => setEditingFeeSharing(prev => ({ ...prev, [c.id]: c.fee_sharing ?? '' }))} disabled={!may('super_centers.edit')} className="flex items-center gap-1 hover:bg-gray-50 rounded px-1 -mx-1 py-0.5 transition-colors group">
                      <span className="text-xs font-medium text-gray-700">
                        {c.fee_sharing != null ? `${Number(c.fee_sharing).toFixed(0)}%` : <span className="text-gray-300">not set</span>}
                      </span>
                      <Pencil size={10} className="text-gray-300 group-hover:text-[#933d18] opacity-0 group-hover:opacity-100 transition-opacity" />
                    </button>
                  )}
                </Td>
                <Td>
                  <div className="flex gap-1">
                    {may('super_centers.edit') && (
                    <Button size="sm" variant="ghost" onClick={() => navigate(`/admin/super-centers/edit/${c.id}`)}>
                      <Edit size={14} />
                    </Button>
                    )}
                    {may('super_centers.delete') && (
                    <Button size="sm" variant="ghost" onClick={() => handleDelete(c.id, c.center_name)}>
                      <Trash2 size={14} className="text-red-500" />
                    </Button>
                    )}
                  </div>
                </Td>
              </Tr>
            ))}
          </Tbody>
        </Table>
      )}
    </div>
  )
}
