-- Tracks Edge Dhibix users authenticated via Edgicode OAuth 2.0 so each new
-- user receives the Edge Dhibix welcome email exactly once.
CREATE TABLE IF NOT EXISTS dhibix_users (
  user_id TEXT PRIMARY KEY,
  email TEXT NOT NULL DEFAULT '',
  display_name TEXT NOT NULL DEFAULT '',
  welcome_sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
