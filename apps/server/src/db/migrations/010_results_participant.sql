-- The share card looks a result up by participant alone; the primary key leads with the session.
CREATE INDEX IF NOT EXISTS results_participant ON results (participant_id);
