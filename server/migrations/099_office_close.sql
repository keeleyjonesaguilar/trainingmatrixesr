-- Office close-out (Keeley's request, 2026-12-09): an admin can close a session the trainer never
-- signed off - e.g. the 11/30-12/1 Brady OSHA 10, whose Day 2 trainer (Marc Myers) never closed it.
-- No trainer signature is made up for it: the roster says who in the office closed it and when.
ALTER TABLE training_sessions ADD COLUMN office_closed_by TEXT;
