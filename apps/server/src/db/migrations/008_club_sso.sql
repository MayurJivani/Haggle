-- Sign in with Futile Club: the player's Club id (never changes) and the name they picked there.
ALTER TABLE users ADD COLUMN club_sub text UNIQUE, ADD COLUMN club_name text;
