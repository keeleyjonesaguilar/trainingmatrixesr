-- eCards Ordered close-out step (Keeley, 2026-12-17): after a First Aid/CPR/AED class the office
-- enters it in Enrollware and orders the AHA eCards from the Training Center. The session page now
-- records that order (date, who, Enrollware class/order numbers, total, card count, receipt, notes)
-- and the Sessions list shows which closed classes still need cards before the 30-day limit.

-- Which training types issue eCards - a setting on each Training Type page, so OSHA 10/30 can be
-- added later. First Aid/CPR/AED to start.
ALTER TABLE master_trainings ADD COLUMN IF NOT EXISTS issues_ecards INTEGER DEFAULT 0;
UPDATE master_trainings SET issues_ecards = 1 WHERE training_id = 'TRN-020';

-- The order itself. ecards_order_date is the date the cards were ordered (YYYY-MM-DD); ordered_by
-- is the user who ticked the step. The details stay when the step is unticked, so ticking it again
-- starts from them.
ALTER TABLE training_sessions ADD COLUMN IF NOT EXISTS ecards_ordered INTEGER DEFAULT 0;
ALTER TABLE training_sessions ADD COLUMN IF NOT EXISTS ecards_order_date TEXT;
ALTER TABLE training_sessions ADD COLUMN IF NOT EXISTS ecards_ordered_by TEXT;
ALTER TABLE training_sessions ADD COLUMN IF NOT EXISTS ecards_class_number TEXT;
ALTER TABLE training_sessions ADD COLUMN IF NOT EXISTS ecards_order_number TEXT;
ALTER TABLE training_sessions ADD COLUMN IF NOT EXISTS ecards_order_total NUMERIC(10, 2);
ALTER TABLE training_sessions ADD COLUMN IF NOT EXISTS ecards_card_count INTEGER;
ALTER TABLE training_sessions ADD COLUMN IF NOT EXISTS ecards_receipt_path TEXT;
ALTER TABLE training_sessions ADD COLUMN IF NOT EXISTS ecards_receipt_filename TEXT;
ALTER TABLE training_sessions ADD COLUMN IF NOT EXISTS ecards_notes TEXT;

-- Every change to a session's eCards step: who, when, and what changed.
CREATE TABLE IF NOT EXISTS session_ecards_log (
  log_id      TEXT PRIMARY KEY,
  session_id  TEXT NOT NULL REFERENCES training_sessions(session_id) ON DELETE CASCADE,
  changed_at  TEXT NOT NULL DEFAULT now_utc_text(),
  changed_by  TEXT,
  details     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_session_ecards_log_session ON session_ecards_log(session_id);
