-- Remove the local allowed-accounts roster; all authenticated Edgicode Central accounts are permitted.
DROP TABLE IF EXISTS user_sessions;
DROP TABLE IF EXISTS users;
