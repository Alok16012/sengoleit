-- Ph.D letters (Research Dept → Master Panel)
--   format      the wording printed in the PDF; empty = the standard wording
--   after_days  Certificate of Provisional Ph.D. Registration: how many days
--               after the Offer Letter's date it may be issued
--   issue_date  the date given to one candidate's certificate when it was issued
-- Only adds columns; safe to run again.
ALTER TABLE letter_settings ADD COLUMN IF NOT EXISTS format text;
ALTER TABLE letter_settings ADD COLUMN IF NOT EXISTS after_days integer;
ALTER TABLE letter_refs     ADD COLUMN IF NOT EXISTS issue_date date;
NOTIFY pgrst, 'reload schema';
