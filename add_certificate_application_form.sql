-- ============================================================
-- APPLY NOW — the application form of the Provisional Certificate.
--
--   certificate_form(student, token, application)
--     what the form carries: the student and academic details from the
--     student's own record and declared results, and the payment of that
--     application (the latest Provisional one when none is named).
--
-- Only reads. Open to the same people as Apply Now — the student with the
-- portal's session, the student's center, the office — and to the Account
-- Dept. and Exam Section, who handle the application.
-- Run once in Supabase -> SQL Editor. Safe to re-run.
-- ============================================================
CREATE OR REPLACE FUNCTION certificate_form(p_student uuid DEFAULT NULL, p_token text DEFAULT NULL, p_application uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE c record;
BEGIN
  SELECT * INTO c FROM _student_caller(p_student, p_token,
    ARRAY['students.view', 'account_dept.view', 'account_dept.other_certificates', 'exam_section.view', 'exam_section.print']);
  RETURN (
    SELECT jsonb_build_object(
      'student_name', s.student_name, 'enrollment_no', s.enrollment_no,
      'fathers_name', s.fathers_name, 'mothers_name', s.mothers_name,
      'program', p.program_name, 'semester_year', p.semester_year,
      'specialization', s.specialization, 'department', d.name, 'session', a.session_name,
      'mobile', s.mobile_no, 'email', s.email,
      'address', jsonb_build_array(s.student_pres_village_town, s.student_pres_landmark, s.student_pres_post_office,
                                   s.student_pres_city, s.student_pres_district, s.student_pres_state, s.student_pres_pin_code),
      'final_semester', r.last_sem, 'passed_on', r.passed_on, 'obtained', r.obtained, 'maximum', r.maximum,
      'application', (SELECT jsonb_build_object('id', x.id, 'status', x.status, 'created_at', x.created_at,
                                -- As on Apply Now: a student is shown the fee, not the center's discount.
                                'amount', x.amount + CASE WHEN c.who = 'Student' THEN x.discount ELSE 0 END,
                                'fee', x.amount + x.discount, 'payment_mode', x.payment_mode,
                                'utr_number', x.utr_number, 'paid_on', x.paid_on)
                        FROM certificate_applications x
                       WHERE x.student_id = s.id AND x.certificate = 'PROVISIONAL'
                         AND (p_application IS NULL OR x.id = p_application)
                       ORDER BY x.created_at DESC LIMIT 1))
      FROM students s
      LEFT JOIN programs p ON p.id = s.programme_id
      LEFT JOIN departments d ON d.id = s.department_id
      LEFT JOIN academic_sessions a ON a.id = s.session_id
      LEFT JOIN LATERAL (
        SELECT max(q.semester) AS last_sem, max(q.declared_at) AS passed_on,
               sum(NULLIF(regexp_replace(COALESCE(q.obtained_marks::text, ''), '[^0-9.]', '', 'g'), '')::numeric) AS obtained,
               sum(NULLIF(regexp_replace(COALESCE(q.total_marks::text, ''), '[^0-9.]', '', 'g'), '')::numeric) AS maximum
          FROM student_results q
         WHERE q.student_id = s.id AND COALESCE(q.status, 'Pending') <> 'Pending') r ON true
     WHERE s.id = c.sid);
END $$;
REVOKE ALL ON FUNCTION certificate_form(uuid, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION certificate_form(uuid, text, uuid) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
