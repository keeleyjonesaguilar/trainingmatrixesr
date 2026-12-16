-- PowerPoints changed for one class (Keeley, 2026-12-16: "In TBT and other trainings, I need to be
-- able to add or replace powerpoints from that training session"). On the session page the office
-- can swap one of the class's standard PowerPoints for another, or add more - toolbox talks have no
-- standard one, so theirs are all added here. The Content page decks and other classes are untouched.

-- A deck uploaded on a session page belongs to that class only: it's kept off the Content page
-- list and goes when the class is deleted.
ALTER TABLE content_decks ADD COLUMN IF NOT EXISTS session_id TEXT REFERENCES training_sessions(session_id) ON DELETE CASCADE;

-- One change to a class's PowerPoints.
--   day       the day of a multi-day course (1, 2, ...); NULL for a one-day class
--   replaces  which standard PowerPoint it stands in for (lib/classPowerpoints.js slot: 't:<training_id>',
--             'd:<deck_id>' or 'empty' for a course day with none); NULL = added after the others
--   deck_id   a Content page deck, or a deck uploaded for this class only
--   position  the order added ones go in
CREATE TABLE IF NOT EXISTS session_powerpoints (
  id          TEXT PRIMARY KEY,
  session_id  TEXT NOT NULL REFERENCES training_sessions(session_id) ON DELETE CASCADE,
  day         INTEGER,
  replaces    TEXT,
  deck_id     TEXT NOT NULL REFERENCES content_decks(deck_id) ON DELETE CASCADE,
  position    INTEGER NOT NULL DEFAULT 0,
  added_by    TEXT,
  added_at    TEXT NOT NULL DEFAULT now_utc_text()
);
CREATE INDEX IF NOT EXISTS idx_session_powerpoints_session ON session_powerpoints(session_id);
