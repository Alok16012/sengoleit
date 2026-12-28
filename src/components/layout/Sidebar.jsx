import { NavLink, useLocation } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { supabase } from '../../lib/supabase'
import {
  University, BookOpen, Building2, Users, FolderOpen,
  Award, CalendarDays, MapPin,
  LayoutDashboard, Wallet, Star,
  UserPlus, FileText, Truck, FileCheck, UserCheck,
  Clock, CheckCircle, XCircle, ClipboardList, CreditCard, Send,
  GraduationCap, ScrollText, BadgeCheck, TrendingUp, Ticket, Tag,
  ChevronDown, ChevronRight, ShieldCheck, IndianRupee, FlaskConical, RefreshCw, UserCog, Network
} from 'lucide-react'
import { moduleForPath } from '../../utils/permissions'
import { fetchPendingCounts } from '../../utils/pendingCounts'

const adminLinks = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/admin/location', icon: MapPin, label: 'Location' },
  { to: '/admin/universities', icon: University, label: 'Universities' },
  { to: '/admin/sessions', icon: CalendarDays, label: 'Sessions' },
  { to: '/admin/departments', icon: FolderOpen, label: 'Departments' },
  { to: '/admin/programs', icon: BookOpen, label: 'Programs' },
  { to: '/admin/boards', icon: ScrollText, label: 'Boards & Univ.' },
  { to: '/admin/schemes', icon: Award, label: 'Schemes' },
  // Master Centers, the super centers under them, and their centers.
  { label: 'Master Center', icon: Network, children: [
    { to: '/admin/master-centers', icon: Network, label: 'Master Centers' },
    { to: '/admin/super-centers', icon: Star, label: 'Super Centers' },
    { to: '/admin/centers', icon: Building2, label: 'Centers' },
  ] },
  { to: '/admin/students', icon: Users, label: 'Students' },
  { to: '/admin/document-department', icon: ShieldCheck, label: 'Document Dept.' },
  { to: '/admin/courier-details', icon: Truck, label: 'Courier Details' },
  { to: '/admin/account-department', icon: Wallet, label: 'Account Dept.' },
  { to: '/admin/payment-summary', icon: CreditCard, label: 'Payment Summary' },
  { to: '/admin/research-department', icon: FlaskConical, label: 'Research Dept.' },
  { to: '/admin/wallet-summary', icon: TrendingUp, label: 'Wallet Summary' },
  { to: '/admin/coupons', icon: Ticket, label: 'Coupon Management' },
  { to: '/admin/fee-management', icon: IndianRupee, label: 'Fee Management' },
  { to: '/admin/center-pricing', icon: Tag, label: 'Center Pricing' },
  { to: '/admin/exam-section', icon: ClipboardList, label: 'Exam Section' },
  { to: '/admin/syllabus', icon: ScrollText, label: 'Syllabus' },
  { to: '/admin/ebooks', icon: BookOpen, label: 'E-Books' },
  { to: '/admin/users', icon: UserCog, label: 'User Management' },
]

const reportItems = (base) => [
  { to: `${base}/reports/pending`, icon: Clock, label: 'Pending Student List' },
  { to: `${base}/reports/hold`, icon: ClipboardList, label: 'Hold Student List' },
  { to: `${base}/reports/forwarding`, icon: Send, label: 'Forwarding Student List' },
  { to: `${base}/reports/approved`, icon: CheckCircle, label: 'Approved Student List' },
  { to: `${base}/reports/rejected`, icon: XCircle, label: 'Rejected Student List' },
  { to: `${base}/reports/document-summary`, icon: FileText, label: 'Document Summary' },
  // Couriers the university sent this centre (entered in admin Courier Details).
  { to: `${base}/courier`, icon: Truck, label: 'Courier Details' },
  // Courier Summary / University Courier are unbuilt ("Coming Soon" shells) —
  // advertising them in the sidebar only sent centers to dead pages.
  { to: `${base}/reports/payment-summary`, icon: CreditCard, label: 'Payment Summary' },
  { to: `${base}/balance`, icon: Wallet, label: 'Wallet Summary' },
  { to: `${base}/reports/course-fee`, icon: GraduationCap, label: 'Center Course Fee' },
  { to: `${base}/reports/syllabus`, icon: ScrollText, label: 'Syllabus' },
  { to: `${base}/reports/credentials`, icon: BadgeCheck, label: 'Credentials' },
  { to: `${base}/reports/progress`, icon: TrendingUp, label: 'Student Progress' },
  { to: `${base}/reports/wallet-coupon`, icon: Ticket, label: 'Wallet Coupon' },
  { to: `${base}/reports/admission-coupon`, icon: Tag, label: 'Admission Coupon' },
  { to: `${base}/reports/course-coupon`, icon: GraduationCap, label: 'Course Coupon' },
  // Discounts on the certificates of Apply Now — given to centers only.
  { to: `${base}/reports/other-coupon`, icon: Award, label: 'Other Coupon' },
]

const superCenterNavGroups = [
  { items: [{ to: '/super-center/dashboard', icon: LayoutDashboard, label: 'Dashboard' }] },
  {
    group: 'Centers',
    items: [
      { to: '/super-center/center-applications', icon: Building2, label: 'Center Applications' },
      { to: '/super-center/centers', icon: Building2, label: 'My Centers' },
      { to: '/super-center/approval-codes', icon: BadgeCheck, label: 'Approval Code' },
    ],
  },
  {
    group: 'Entry',
    items: [
      { to: '/super-center/students', icon: Users, label: 'Registered Student List', end: true },
      // Courier Entry is an unbuilt "Coming Soon" shell — hidden until it exists.
    ],
  },
  {
    group: 'Reports',
    items: reportItems('/super-center').filter(
      item => ![
        '/super-center/reports/course-fee',
        '/super-center/reports/credentials',
        '/super-center/reports/wallet-coupon',
        '/super-center/reports/admission-coupon',
        '/super-center/reports/course-coupon',
        '/super-center/reports/other-coupon',
        '/super-center/reports/progress',   // unbuilt "Coming Soon" shell
      ].includes(item.to)
    ),
  },
]

const centerNavGroups = [
  { items: [{ to: '/center/dashboard', icon: LayoutDashboard, label: 'Dashboard' }] },
  {
    group: 'Entry',
    items: [
      { to: '/center/students/new', icon: UserPlus, label: 'Student Entry', end: true },
      { to: '/center/students', icon: Users, label: 'Student Status List', end: true },
      // Raising the next term's re-registration is a routine, recurring job —
      // it needed its own screen, not one button buried in a student's row.
      { to: '/center/re-registration', icon: RefreshCw, label: 'Re-Registration' },
      { to: '/center/balance', icon: Wallet, label: 'Wallet Summary' },
      // Courier Entry / Answersheet / Supplementary are unbuilt "Coming Soon"
      // shells — hidden until the features exist.
    ],
  },
  {
    group: 'Reports',
    // Wallet Summary lives in the Entry group for centers (renamed from Payment
    // Deposit); also hide the pending/hold/rejected/progress lists for centers.
    items: reportItems('/center').filter(item => ![
      '/center/balance',
      '/center/reports/pending',
      '/center/reports/hold',
      '/center/reports/rejected',
      '/center/reports/progress',
    ].includes(item.to)),
  },
]

const masterNavGroups = [
  { items: [
    { to: '/master/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
    { to: '/master/super-centers', icon: Star, label: 'Super Centers' },
    { to: '/master/centers', icon: Building2, label: 'Centers' },
    { to: '/master/students', icon: Users, label: 'Students' },
  ] },
]

// Document Verification login — the Document Dept page only.
const docDeptNavGroups = [
  { items: [{ to: '/admin/document-department', icon: ShieldCheck, label: 'Document Dept.' }] },
]

const studentNavGroups = [
  { items: [{ to: '/student/dashboard', icon: LayoutDashboard, label: 'Dashboard' }] },
]

export default function Sidebar() {
  const { profile, user, can } = useAuth()
  const [centerName, setCenterName] = useState('')
  const [studentEntry, setStudentEntry] = useState(false)   // super center: switched on by the university

  const role = profile?.role || user?.user_metadata?.role || 'admin'
  const [collapsed, setCollapsed] = useState({})

  const toggleGroup = (group) =>
    setCollapsed(prev => ({ ...prev, [group]: !prev[group] }))

  useEffect(() => {
    if ((role === 'super_center' || role === 'center') && user?.email) {
      supabase.from('centers').select('*').eq('email', user.email).single()
        .then(({ data }) => { if (data) { setCenterName(data.center_name); setStudentEntry(!!data.student_entry) } })
    }
  }, [role, user?.email])

  const staffMayOpen = (l) => {
    const m = moduleForPath(l.to)
    return m && (m.key === 'users' ? can('users.manage') : can(`${m.key}.view`))
  }

  const navGroups =
    role === 'admin' ? [{ items: adminLinks }] :
    // A staff login sees the admin pages its role may open.
    role === 'staff' ? [{ items: adminLinks
      .map(l => (l.children ? { ...l, children: l.children.filter(staffMayOpen) } : l))
      .filter(l => (l.children ? l.children.length > 0 : staffMayOpen(l))) }] :
    role === 'super_center' ? superCenterNavGroups.map(g => (g.group === 'Entry' && studentEntry
      ? { ...g, items: [{ to: '/super-center/students/new', icon: UserPlus, label: 'Student Entry', end: true }, ...g.items] } : g)) :
    role === 'center' ? centerNavGroups :
    role === 'master_center' ? masterNavGroups :
    role === 'document_dept' ? docDeptNavGroups :
    studentNavGroups

  // Work waiting in each department this login can open — a count beside the
  // link. Refreshed on every page change and once a minute.
  const [pending, setPending] = useState({})
  const { pathname } = useLocation()
  const staffLike = role === 'admin' || role === 'staff' || role === 'document_dept'
  const pendingPaths = staffLike ? navGroups.flatMap(g => g.items.flatMap(i => (i.children || [i]).map(c => c.to))).join('|') : ''
  useEffect(() => {
    if (!pendingPaths) return
    let off = false
    const load = () => fetchPendingCounts(pendingPaths.split('|')).then(c => { if (!off) setPending(c) }).catch(() => {})
    load()
    const t = setInterval(load, 60000)
    return () => { off = true; clearInterval(t) }
  }, [pendingPaths, pathname])

  const roleLabel =
    role === 'admin' ? 'Administration' :
    role === 'super_center' ? 'Super Center Portal' :
    role === 'center' ? 'Center Portal' :
    role === 'master_center' ? 'Master Center Portal' :
    role === 'document_dept' ? 'Document Verification' :
    role === 'staff' ? 'Staff' :
    'Student Portal'

  return (
    <div className="flex flex-col h-full bg-white border-r border-gray-100 w-64 shrink-0">

      {/* Brand */}
      <div className="p-5 flex items-center space-x-3 border-b border-gray-50">
        <div className="h-10 w-10 bg-[#933d18] rounded-xl flex items-center justify-center flex-shrink-0 shadow-sm">
          <img src="/assets/logo.png" alt="Logo" className="w-7 h-7 object-contain"
            onError={e => { e.target.style.display = 'none'; e.target.parentNode.innerHTML = '<span style="color:white;font-weight:900;font-size:1.1rem">S</span>' }} />
        </div>
        <div>
          <h1 className="text-base font-black text-gray-900 leading-tight truncate max-w-[160px]">
            {role === 'super_center' || role === 'center' ? (centerName || 'My Portal') : role === 'master_center' ? (profile?.full_name || 'My Portal') : 'Sengol'}
          </h1>
          <span className="text-[10px] font-bold text-[#933d18] uppercase tracking-[0.2em]">
            {role === 'super_center' ? 'Super Center' : role === 'center' ? 'Center' : role === 'master_center' ? 'Master Center' : 'University'}
          </span>
        </div>
      </div>

      {/* Nav */}
      <div className="flex-1 px-3 py-4 overflow-y-auto">
        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest px-3 mb-2">{roleLabel}</p>
        <nav>
          {navGroups.map((section, idx) => {
            const isCollapsed = section.group ? !!collapsed[section.group] : false
            return (
              <div key={idx}>
                {section.group && (
                  <button
                    onClick={() => toggleGroup(section.group)}
                    className="w-full flex items-center justify-between px-3 pt-4 pb-1.5 group"
                  >
                    <span className="text-[9px] font-extrabold text-[#933d18]/60 uppercase tracking-[0.18em] group-hover:text-[#933d18]/90 transition-colors">
                      {section.group}
                    </span>
                    {isCollapsed
                      ? <ChevronRight size={12} className="text-[#933d18]/40 group-hover:text-[#933d18]/80 transition-colors" />
                      : <ChevronDown size={12} className="text-[#933d18]/40 group-hover:text-[#933d18]/80 transition-colors" />
                    }
                  </button>
                )}
                {!isCollapsed && (
                  <div className="space-y-0.5">
                    {section.items.flatMap(item => {
                      if (!item.children) return [item]
                      // Open while one of its pages is, unless closed by hand.
                      const inside = item.children.some(c => pathname === c.to || pathname.startsWith(c.to + '/'))
                      const open = collapsed[item.label] === undefined ? inside : !collapsed[item.label]
                      return [{ ...item, open, inside }, ...(open ? item.children.map(c => ({ ...c, nested: true })) : [])]
                    }).map(({ to, icon: Icon, label, end, nested, children, open, inside }) => (children ? (
                      <button key={label} type="button" aria-expanded={open}
                        onClick={() => setCollapsed(prev => ({ ...prev, [label]: open }))}
                        className={`w-full flex items-center px-3 py-2.5 text-sm font-medium rounded-xl transition-all duration-150 gap-3 hover:bg-gray-50 ${inside ? 'text-[#933d18]' : 'text-gray-600 hover:text-gray-900'}`}>
                        <Icon size={16} className={inside ? 'text-[#933d18]' : 'text-gray-400'} />
                        {label}
                        {open ? <ChevronDown size={14} className="ml-auto text-gray-400" /> : <ChevronRight size={14} className="ml-auto text-gray-400" />}
                      </button>
                    ) : (
                      <NavLink
                        key={to}
                        to={to}
                        end={end}
                        className={({ isActive }) =>
                          `flex items-center ${nested ? 'ml-5 px-3 py-2' : 'px-3 py-2.5'} text-sm font-medium rounded-xl transition-all duration-150 gap-3 ${
                            isActive
                              ? 'bg-[#933d18] text-white shadow-sm'
                              : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
                          }`
                        }
                      >
                        {({ isActive }) => (
                          <>
                            <Icon size={16} className={isActive ? 'text-white/80' : 'text-gray-400'} />
                            {label}
                            {pending[to]?.total > 0 && (
                              <span
                                title={pending[to].parts.map(([l, n]) => `${l}: ${n}`).join('\n')}
                                className={`ml-auto text-[10px] font-black px-1.5 py-0.5 rounded-full min-w-5 text-center ${isActive ? 'bg-white text-[#933d18]' : 'bg-red-500 text-white'}`}>
                                {pending[to].total > 99 ? '99+' : pending[to].total}
                              </span>
                            )}
                          </>
                        )}
                      </NavLink>
                    )))}
                  </div>
                )}
              </div>
            )
          })}
        </nav>
      </div>
    </div>
  )
}
