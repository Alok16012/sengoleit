-- "Department of" on the Ph.D. student entry form. Printed on the Certificate
-- of Provisional Ph.D. Registration ("... under the Department of ___").
-- Safe to run more than once; adds an empty column, changes no student.
ALTER TABLE public.students ADD COLUMN IF NOT EXISTS department_of TEXT;
NOTIFY pgrst, 'reload schema';
