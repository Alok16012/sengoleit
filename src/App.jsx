import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { StudentAuthProvider } from './context/StudentAuthContext'
import AppLayout from './components/layout/AppLayout'

import Login from './pages/auth/Login'
import Register from './pages/auth/Register'
import Dashboard from './pages/Dashboard'

// Admin
import Universities from './pages/admin/Universities'
import UniversityForm from './pages/admin/UniversityForm'
import Programs from './pages/admin/Programs'
import ProgramForm from './pages/admin/ProgramForm'
import MasterCenters from './pages/admin/MasterCenters'
import SuperCenters from './pages/admin/SuperCenters'
import Centers from './pages/admin/Centers'
import CenterForm from './pages/admin/CenterForm'
import Students from './pages/admin/Students'
import StudentForm from './pages/admin/StudentForm'
import ExamSection from './pages/admin/ExamSection'
import Syllabus from './pages/admin/Syllabus'
import Departments from './pages/admin/Departments'
import Schemes from './pages/admin/Schemes'
import SchemeForm from './pages/admin/SchemeForm'
import Sessions from './pages/admin/Sessions'
import SessionForm from './pages/admin/SessionForm'
import Location from './pages/admin/Location'
import AccountDepartment from './pages/admin/AccountDepartment'
import DocumentDepartment from './pages/admin/DocumentDepartment'
import ResearchDepartment from './pages/admin/ResearchDepartment'
import FeeManagement from './pages/admin/FeeManagement'
import Boards from './pages/admin/Boards'
import WalletSummary from './pages/admin/WalletSummary'
import CouponManagement from './pages/admin/CouponManagement'
import CenterPricing from './pages/admin/CenterPricing'

// Super Center portal
import SuperCenterDashboard from './pages/super-center/SuperCenterDashboard'
import CenterApplications from './pages/super-center/CenterApplications'
import MyCenters from './pages/super-center/MyCenters'
import SubCenterForm from './pages/super-center/SubCenterForm'
import SuperCenterStudents from './pages/super-center/SuperCenterStudents'
import SuperCenterProfile from './pages/super-center/SuperCenterProfile'

// Master Center portal
import MasterPortal from './pages/master/MasterPortal'

// Center portal
import CenterDashboard from './pages/center/CenterDashboard'
import CenterStudents from './pages/center/CenterStudents'
import CenterReRegistration from './pages/center/CenterReRegistration'
import CenterSettings from './pages/center/CenterSettings'
import CenterProfile from './pages/center/CenterProfile'

// Public
import CenterRegistrationForm from './pages/public/CenterRegistrationForm'

// Center documents
import CenterDocuments from './pages/center/CenterDocuments'

// Shared
import ProgramsView from './pages/shared/ProgramsView'
import BalanceView from './pages/shared/BalanceView'
import PaymentSummary from './pages/shared/PaymentSummary'
import StudentListReport from './pages/shared/StudentListReport'
import CourseFeeView from './pages/shared/CourseFeeView'
import ComingSoon from './pages/shared/ComingSoon'
import CouponView from './pages/shared/CouponView'

// Student
import StudentLogin from './pages/student/StudentLogin'
import StudentLayout from './pages/student/StudentLayout'
import StudentDashboard from './pages/student/StudentDashboard'
import StudentProfile from './pages/student/StudentProfile'
import StudentFees from './pages/student/StudentFees'
import StudentPayFees from './pages/student/StudentPayFees'
import StudentResults from './pages/student/StudentResults'
import StudentApplyNow from './pages/student/StudentApplyNow'
import StudentAdmissionForm from './pages/student/StudentAdmissionForm'
import StudentSettings from './pages/student/StudentSettings'
import StudentOfferLetter from './pages/student/StudentOfferLetter'
import StudentEntranceClearance from './pages/student/StudentEntranceClearance'
import StudentHallTicket from './pages/student/StudentHallTicket'
import StudentSyllabus from './pages/student/StudentSyllabus'
import StudentEBooks from './pages/student/StudentEBooks'
import EBooks from './pages/admin/EBooks'
import CourierDetails from './pages/admin/CourierDetails'
import CourierView from './pages/shared/CourierView'
import UserManagement from './pages/admin/UserManagement'
import DocumentSummary from './pages/shared/DocumentSummary'
import SyllabusReport from './pages/shared/SyllabusReport'
import CenterCredentials from './pages/center/CenterCredentials'
import StudentIDCard from './pages/student/StudentIDCard'
import StudentRegistrationSlip from './pages/student/StudentRegistrationSlip'

function RoleRedirect() {
  const { profile, loading } = useAuth()
  if (loading) return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="w-8 h-8 border-4 border-[#933d18] border-t-transparent rounded-full animate-spin" />
    </div>
  )
  if (profile?.role === 'super_center') return <Navigate to="/super-center/dashboard" replace />
  if (profile?.role === 'master_center') return <Navigate to="/master/dashboard" replace />
  if (profile?.role === 'center') return <Navigate to="/center/dashboard" replace />
  if (profile?.role === 'student') return <Navigate to="/student/dashboard" replace />
  if (profile?.role === 'document_dept') return <Navigate to="/admin/document-department" replace />
  if (profile?.role === 'staff') return <Navigate to="/dashboard" replace />
  return <Navigate to="/dashboard" replace />
}

export default function App() {
  return (
    <AuthProvider>
      <StudentAuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />

          {/* Public routes — no auth required */}
          <Route path="/apply/:superCenterCode" element={<CenterRegistrationForm />} />

          {/* Student portal — separate auth (enrollment no + password) */}
          <Route path="/student/login" element={<StudentLogin />} />
          <Route element={<StudentLayout />}>
            <Route path="/student/dashboard" element={<StudentDashboard />} />
            <Route path="/student/profile" element={<StudentProfile />} />
            <Route path="/student/settings" element={<StudentSettings />} />
            <Route path="/student/fees" element={<StudentFees />} />
            <Route path="/student/pay" element={<StudentPayFees />} />
            <Route path="/student/results" element={<StudentResults />} />
            <Route path="/student/apply-now" element={<StudentApplyNow />} />
            <Route path="/student/admission-form" element={<StudentAdmissionForm />} />
            <Route path="/student/registration-slip" element={<StudentRegistrationSlip />} />
            <Route path="/student/hall-ticket" element={<StudentHallTicket />} />
            <Route path="/student/offer-letter" element={<StudentOfferLetter />} />
            <Route path="/student/entrance-clearance" element={<StudentEntranceClearance />} />
            <Route path="/student/id-card" element={<StudentIDCard />} />
            {/* Admit cards are handed out by the center, so the student portal
                does not carry one — an old bookmark lands on the dashboard. */}
            <Route path="/student/admit-card" element={<Navigate to="/student/dashboard" replace />} />
            <Route path="/student/online-exam" element={<ComingSoon title="Online Exam" description="Appear for your scheduled online exams" />} />
            <Route path="/student/syllabus" element={<StudentSyllabus />} />
            <Route path="/student/ebook" element={<StudentEBooks />} />
          </Route>

          <Route element={<AppLayout />}>
            <Route path="/" element={<RoleRedirect />} />
            <Route path="/dashboard" element={<Dashboard />} />

            {/* Admin routes */}
            <Route path="/admin/universities" element={<Universities />} />
            <Route path="/admin/universities/new" element={<UniversityForm />} />
            <Route path="/admin/universities/edit/:id" element={<UniversityForm />} />

            <Route path="/admin/programs" element={<Programs />} />
            <Route path="/admin/programs/new" element={<ProgramForm />} />
            <Route path="/admin/programs/edit/:id" element={<ProgramForm />} />

            <Route path="/admin/master-centers" element={<MasterCenters />} />
            <Route path="/admin/super-centers" element={<SuperCenters />} />
            <Route path="/admin/super-centers/new" element={<CenterForm />} />
            <Route path="/admin/super-centers/edit/:id" element={<CenterForm />} />

            <Route path="/admin/centers" element={<Centers />} />
            <Route path="/admin/centers/new" element={<CenterForm />} />
            <Route path="/admin/centers/edit/:id" element={<CenterForm />} />

            <Route path="/admin/students" element={<Students />} />
            <Route path="/admin/students/new" element={<StudentForm />} />
            <Route path="/admin/students/edit/:id" element={<StudentForm />} />
            <Route path="/admin/students/view/:id" element={<StudentForm viewOnly />} />

            <Route path="/admin/departments" element={<Departments />} />

            <Route path="/admin/schemes" element={<Schemes />} />
            <Route path="/admin/schemes/new" element={<SchemeForm />} />
            <Route path="/admin/schemes/edit/:id" element={<SchemeForm />} />

            <Route path="/admin/sessions" element={<Sessions />} />
            <Route path="/admin/sessions/new" element={<SessionForm />} />
            <Route path="/admin/sessions/edit/:id" element={<SessionForm />} />

            <Route path="/admin/location" element={<Location />} />
            <Route path="/admin/account-department" element={<AccountDepartment />} />
            <Route path="/admin/payment-summary" element={<PaymentSummary />} />
            <Route path="/admin/document-department" element={<DocumentDepartment />} />
            <Route path="/admin/research-department" element={<ResearchDepartment />} />
            <Route path="/admin/fee-management" element={<FeeManagement />} />
            <Route path="/admin/boards" element={<Boards />} />
            <Route path="/admin/wallet-summary" element={<WalletSummary />} />
            <Route path="/admin/coupons" element={<CouponManagement />} />
            <Route path="/admin/center-pricing" element={<CenterPricing />} />
            <Route path="/admin/exam-section" element={<ExamSection />} />
            <Route path="/admin/syllabus" element={<Syllabus />} />
            <Route path="/admin/ebooks" element={<EBooks />} />
            <Route path="/admin/courier-details" element={<CourierDetails />} />
            <Route path="/admin/users" element={<UserManagement />} />

            {/* Master Center portal */}
            <Route path="/master/dashboard" element={<MasterPortal page="dashboard" />} />
            <Route path="/master/super-centers" element={<MasterPortal page="supers" />} />
            <Route path="/master/centers" element={<MasterPortal page="centers" />} />
            <Route path="/master/students" element={<MasterPortal page="students" />} />

            {/* Super Center portal */}
            <Route path="/super-center/dashboard" element={<SuperCenterDashboard />} />
            <Route path="/super-center/profile" element={<SuperCenterProfile />} />
            <Route path="/super-center/center-applications" element={<CenterApplications />} />
            <Route path="/super-center/centers" element={<MyCenters />} />
            <Route path="/super-center/centers/new" element={<SubCenterForm />} />
            <Route path="/super-center/centers/edit/:id" element={<SubCenterForm />} />
            <Route path="/super-center/students" element={<SuperCenterStudents />} />
            <Route path="/super-center/students/new" element={<StudentForm />} />
            <Route path="/super-center/students/edit/:id" element={<StudentForm />} />
            <Route path="/super-center/programs" element={<ProgramsView />} />
            <Route path="/super-center/balance" element={<BalanceView />} />

            {/* Super Center new entry routes */}
            <Route path="/super-center/documents" element={<CenterDocuments />} />
            <Route path="/super-center/courier" element={<CourierView />} />
            <Route path="/super-center/answersheet" element={<ComingSoon title="Student Answersheet" description="Answersheet submission and tracking" />} />
            <Route path="/super-center/supplementary" element={<ComingSoon title="Supplementary Student" description="Supplementary exam registration" />} />

            {/* Super Center report routes */}
            <Route path="/super-center/reports/pending" element={<StudentListReport status="Pending" />} />
            <Route path="/super-center/reports/hold" element={<StudentListReport status="Hold" />} />
            <Route path="/super-center/reports/forwarding" element={<StudentListReport status="Forwarding" />} />
            <Route path="/super-center/reports/approved" element={<StudentListReport status="Approved" />} />
            <Route path="/super-center/reports/rejected" element={<StudentListReport status="Rejected" />} />
            <Route path="/super-center/reports/document-summary" element={<DocumentSummary />} />
            <Route path="/super-center/reports/payment-summary" element={<PaymentSummary />} />
            <Route path="/super-center/reports/courier-summary" element={<ComingSoon title="Center Courier Summary" description="Courier dispatch summary for centers" />} />
            <Route path="/super-center/reports/university-courier" element={<ComingSoon title="University Courier" description="Courier dispatches to university" />} />
            <Route path="/super-center/reports/course-fee" element={<CourseFeeView />} />
            <Route path="/super-center/reports/syllabus" element={<SyllabusReport />} />
            <Route path="/super-center/reports/credentials" element={<ComingSoon title="Credentials" description="Student credentials and certificates" />} />
            <Route path="/super-center/reports/progress" element={<ComingSoon title="Student Progress" description="Academic progress tracking" />} />
            <Route path="/super-center/reports/wallet-coupon" element={<CouponView type="wallet" />} />
            <Route path="/super-center/reports/admission-coupon" element={<CouponView type="admission" />} />
            <Route path="/super-center/reports/course-coupon" element={<CouponView type="course" />} />
            <Route path="/super-center/approval-codes" element={<CouponView type="approval" />} />

            {/* Center portal */}
            <Route path="/center/dashboard" element={<CenterDashboard />} />
            <Route path="/center/students" element={<CenterStudents />} />
            <Route path="/center/students/new" element={<StudentForm />} />
            <Route path="/center/students/edit/:id" element={<StudentForm />} />
            <Route path="/center/re-registration" element={<CenterReRegistration />} />
            <Route path="/center/programs" element={<ProgramsView />} />
            <Route path="/center/balance" element={<BalanceView />} />
            <Route path="/center/settings" element={<CenterSettings />} />
            <Route path="/center/profile" element={<CenterProfile />} />
            <Route path="/center/documents" element={<CenterDocuments />} />
            <Route path="/center/courier" element={<CourierView />} />
            <Route path="/center/answersheet" element={<ComingSoon title="Student Answersheet" description="Answersheet submission and tracking" />} />
            <Route path="/center/supplementary" element={<ComingSoon title="Supplementary Student" description="Supplementary exam registration" />} />

            {/* Center report routes */}
            <Route path="/center/reports/pending" element={<StudentListReport status="Pending" />} />
            <Route path="/center/reports/hold" element={<StudentListReport status="Hold" />} />
            <Route path="/center/reports/forwarding" element={<StudentListReport status="Forwarding" />} />
            <Route path="/center/reports/approved" element={<StudentListReport status="Approved" />} />
            <Route path="/center/reports/rejected" element={<StudentListReport status="Rejected" />} />
            <Route path="/center/reports/document-summary" element={<DocumentSummary />} />
            <Route path="/center/reports/payment-summary" element={<PaymentSummary />} />
            <Route path="/center/reports/courier-summary" element={<ComingSoon title="Center Courier Summary" description="Courier dispatch summary for centers" />} />
            <Route path="/center/reports/university-courier" element={<ComingSoon title="University Courier" description="Courier dispatches to university" />} />
            <Route path="/center/reports/course-fee" element={<CourseFeeView />} />
            <Route path="/center/reports/syllabus" element={<SyllabusReport />} />
            <Route path="/center/reports/credentials" element={<CenterCredentials />} />
            <Route path="/center/reports/progress" element={<ComingSoon title="Student Progress" description="Academic progress tracking" />} />
            <Route path="/center/reports/wallet-coupon" element={<CouponView type="wallet" />} />
            <Route path="/center/reports/admission-coupon" element={<CouponView type="admission" />} />
            <Route path="/center/reports/course-coupon" element={<CouponView type="course" />} />
            <Route path="/center/reports/other-coupon" element={<CouponView type="other" />} />

          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
      </StudentAuthProvider>
    </AuthProvider>
  )
}
