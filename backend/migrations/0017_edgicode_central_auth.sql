-- Link Edge Dhibix administrator accounts to Edgicode Central identities.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS central_user_id TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS display_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE users
  ALTER COLUMN password_hash DROP NOT NULL,
  ALTER COLUMN password_hash SET DEFAULT '';

CREATE INDEX IF NOT EXISTS users_central_user_id_idx ON users(central_user_id);
