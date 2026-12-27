import { useState } from 'react'
import { useStudentAuth } from '../../context/StudentAuthContext'
import CertificateApply from '../../components/CertificateApply'
import PendingDocsModal from '../../components/PendingDocsModal'
import { Notice } from '../../components/ui/FormBits'
import { studentSession } from '../../utils/studentSelf'

// Student portal → Apply Now: the certificates of a finished course.
export default function StudentApplyNow() {
  const { student } = useStudentAuth()
  const [docs, setDocs] = useState(false)
  const token = studentSession()?.token
  return (
    <div className="p-6 max-w-3xl space-y-4">
      <div>
        <h1 className="text-xl font-black text-gray-900">Apply Now</h1>
        <p className="text-sm text-gray-500 mt-0.5">Apply for a certificate and pay its fee by QR code or bank deposit.</p>
      </div>
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        {token ? <CertificateApply student={student} token={token} onPendingDocs={() => setDocs(true)} />
          : <Notice>Please sign out and sign in again to apply.</Notice>}
      </div>
      {docs && <PendingDocsModal student={student} token={token} onClose={() => setDocs(false)} />}
    </div>
  )
}
