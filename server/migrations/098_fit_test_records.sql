-- Respirator Fit Test Record for Respiratory Fit Testing (TRN-084) sessions (Keeley's request,
-- 2026-12-08: "make fit testing a special document like CPR/First Aid has"). Unlike the AHA
-- roster (one form per class), the fit test record is one page per person, so the results live on
-- each attendee. See server/lib/fitTest.js.

-- The class-wide choices the trainer picks once at close-out (prefill for the edit pages), whether
-- results were recorded at all (sessions closed before this have none, and are left alone), and
-- the combined PDF of every person's page that goes out with the close-out email.
ALTER TABLE training_sessions ADD COLUMN ft_recorded INTEGER NOT NULL DEFAULT 0;
ALTER TABLE training_sessions ADD COLUMN ft_respirator TEXT;
ALTER TABLE training_sessions ADD COLUMN ft_brand_model TEXT;
ALTER TABLE training_sessions ADD COLUMN ft_test_type TEXT;
ALTER TABLE training_sessions ADD COLUMN ft_records_pdf_path TEXT;

-- Each person's own result, as the paper form records it. fit_result is pass / fail /
-- not_performed; only pass earns the certificate and the training record. fit_document_id is the
-- copy filed on their employee profile's Documents, kept so a rebuild updates it in place.
ALTER TABLE session_attendees ADD COLUMN fit_respirator TEXT;
ALTER TABLE session_attendees ADD COLUMN fit_brand_model TEXT;
ALTER TABLE session_attendees ADD COLUMN fit_size TEXT;
ALTER TABLE session_attendees ADD COLUMN fit_test_type TEXT;
ALTER TABLE session_attendees ADD COLUMN fit_taste_threshold TEXT;
ALTER TABLE session_attendees ADD COLUMN fit_fit_factor TEXT;
ALTER TABLE session_attendees ADD COLUMN fit_result TEXT;
ALTER TABLE session_attendees ADD COLUMN fit_not_performed_reason TEXT;
ALTER TABLE session_attendees ADD COLUMN fit_not_performed_other TEXT;
ALTER TABLE session_attendees ADD COLUMN fit_record_path TEXT;
ALTER TABLE session_attendees ADD COLUMN fit_document_id TEXT;

-- Someone whose fit test was a Fail or wasn't performed: linked to their profile, but no record.
ALTER TABLE session_attendees DROP CONSTRAINT session_attendees_processing_status_check;
ALTER TABLE session_attendees ADD CONSTRAINT session_attendees_processing_status_check
  CHECK (processing_status IN ('pending', 'linked', 'no_catalog_match', 'failed', 'incomplete_attendance', 'fit_test_not_passed'));

-- Everyone who passes also gets the N95 Voluntary Respirator Use Form (OSHA 1910.134 Appendix D),
-- signed with their own sign-in signature and the trainer's close-out signature, filed on their
-- profile Documents (Keeley's request, 2026-12-09). Removed again if their result changes from Pass.
ALTER TABLE session_attendees ADD COLUMN fit_voluntary_path TEXT;
ALTER TABLE session_attendees ADD COLUMN fit_voluntary_document_id TEXT;
