package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"
)

type User struct {
	ID                 string    `json:"id"`
	Username           string    `json:"username"`
	Email              string    `json:"email"`
	PasswordHash       string    `json:"-"`
	GivenName          string    `json:"given_name"`
	Surname            string    `json:"surname"`
	Role               string    `json:"role"`
	MustChangePassword bool      `json:"must_change_password"`
	CreatedAt          time.Time `json:"created_at"`
	UpdatedAt          time.Time `json:"updated_at"`
}

type Session struct {
	ID        string    `json:"id"`
	TokenHash string    `json:"-"`
	UserID    string    `json:"user_id"`
	ExpiresAt time.Time `json:"expires_at"`
	CreatedAt time.Time `json:"created_at"`
	IPAddress string    `json:"ip_address"`
	UserAgent string    `json:"user_agent"`
}

const userCols = `id, username, email, password_hash, given_name, surname, role, must_change_password, created_at, updated_at`

func scanUser(scanner interface{ Scan(...any) error }) (*User, error) {
	var u User
	err := scanner.Scan(
		&u.ID,
		&u.Username,
		&u.Email,
		&u.PasswordHash,
		&u.GivenName,
		&u.Surname,
		&u.Role,
		&u.MustChangePassword,
		&u.CreatedAt,
		&u.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	return &u, nil
}

// SuperAdminExists checks whether any super admin account exists in the database.
func (s *Store) SuperAdminExists(ctx context.Context) (bool, error) {
	var exists bool
	err := s.DB.QueryRowContext(ctx, `
		SELECT EXISTS(
			SELECT 1 FROM users 
			WHERE role = 'super_admin' 
			   OR LOWER(username) = 'mood810' 
			   OR LOWER(email) = 'mahmood.kaliika@edgicode.com'
		)
	`).Scan(&exists)
	return exists, err
}

// GetUserByUsername retrieves a user strictly by their username (case-insensitive).
func (s *Store) GetUserByUsername(ctx context.Context, username string) (*User, error) {
	clean := strings.ToLower(strings.TrimSpace(username))
	row := s.DB.QueryRowContext(ctx, `
		SELECT `+userCols+`
		FROM users
		WHERE LOWER(username) = $1
		LIMIT 1
	`, clean)

	u, err := scanUser(row)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return u, nil
}

// GetUserByID retrieves a user by their unique UUID.
func (s *Store) GetUserByID(ctx context.Context, id string) (*User, error) {
	row := s.DB.QueryRowContext(ctx, `
		SELECT `+userCols+`
		FROM users
		WHERE id = $1
	`, id)

	u, err := scanUser(row)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return u, nil
}

// CreateUser inserts a new user record.
func (s *Store) CreateUser(ctx context.Context, u *User) error {
	_, err := s.DB.ExecContext(ctx, `
		INSERT INTO users (
			id, username, email, password_hash, given_name, surname, role, must_change_password, created_at, updated_at
		) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
	`, u.ID, u.Username, u.Email, u.PasswordHash, u.GivenName, u.Surname, u.Role, u.MustChangePassword, u.CreatedAt, u.UpdatedAt)
	return err
}

// UpdatePassword sets a new password hash and updates the must_change_password flag.
func (s *Store) UpdatePassword(ctx context.Context, userID, newHash string, mustChangePassword bool) error {
	res, err := s.DB.ExecContext(ctx, `
		UPDATE users
		SET password_hash = $1, must_change_password = $2, updated_at = now()
		WHERE id = $3
	`, newHash, mustChangePassword, userID)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// CreateSession inserts an active session record.
func (s *Store) CreateSession(ctx context.Context, sess *Session) error {
	_, err := s.DB.ExecContext(ctx, `
		INSERT INTO user_sessions (
			id, token_hash, user_id, expires_at, created_at, ip_address, user_agent
		) VALUES ($1, $2, $3, $4, $5, $6, $7)
	`, sess.ID, sess.TokenHash, sess.UserID, sess.ExpiresAt, sess.CreatedAt, sess.IPAddress, sess.UserAgent)
	return err
}

// GetSessionAndUser verifies a session token hash and returns the user if the session is not expired.
func (s *Store) GetSessionAndUser(ctx context.Context, tokenHash string) (*Session, *User, error) {
	row := s.DB.QueryRowContext(ctx, `
		SELECT 
			s.id, s.token_hash, s.user_id, s.expires_at, s.created_at, s.ip_address, s.user_agent,
			u.id, u.username, u.email, u.password_hash, u.given_name, u.surname, u.role, u.must_change_password, u.created_at, u.updated_at
		FROM user_sessions s
		JOIN users u ON u.id = s.user_id
		WHERE s.token_hash = $1 AND s.expires_at > now()
	`, tokenHash)

	var sess Session
	var u User
	err := row.Scan(
		&sess.ID,
		&sess.TokenHash,
		&sess.UserID,
		&sess.ExpiresAt,
		&sess.CreatedAt,
		&sess.IPAddress,
		&sess.UserAgent,
		&u.ID,
		&u.Username,
		&u.Email,
		&u.PasswordHash,
		&u.GivenName,
		&u.Surname,
		&u.Role,
		&u.MustChangePassword,
		&u.CreatedAt,
		&u.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil, ErrNotFound
	}
	if err != nil {
		return nil, nil, err
	}
	return &sess, &u, nil
}

// DeleteSession invalidates a session token immediately.
func (s *Store) DeleteSession(ctx context.Context, tokenHash string) error {
	_, err := s.DB.ExecContext(ctx, `DELETE FROM user_sessions WHERE token_hash = $1`, tokenHash)
	return err
}

// DeleteUserSessions invalidates all sessions for a user (e.g. upon password change).
func (s *Store) DeleteUserSessions(ctx context.Context, userID string) error {
	_, err := s.DB.ExecContext(ctx, `DELETE FROM user_sessions WHERE user_id = $1`, userID)
	return err
}

// PruneExpiredSessions cleans up expired sessions from the database.
func (s *Store) PruneExpiredSessions(ctx context.Context) error {
	_, err := s.DB.ExecContext(ctx, `DELETE FROM user_sessions WHERE expires_at <= now()`)
	return err
}

// ListUsers retrieves all registered users (excluding password hashes).
func (s *Store) ListUsers(ctx context.Context) ([]User, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT `+userCols+`
		FROM users
		ORDER BY created_at ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []User
	for rows.Next() {
		u, err := scanUser(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *u)
	}
	return out, rows.Err()
}

// ProtectedUserID defines the immutable root system account that can never be deleted and can only be edited by themselves.
const ProtectedUserID = "149f8e7c-1325-48b5-92b2-a633e63593ff"

// UpdateUser updates an existing user record.
func (s *Store) UpdateUser(ctx context.Context, u *User) error {
	res, err := s.DB.ExecContext(ctx, `
		UPDATE users
		SET username = $1, email = $2, password_hash = $3, given_name = $4, surname = $5, role = $6, must_change_password = $7, updated_at = $8
		WHERE id = $9
	`, u.Username, u.Email, u.PasswordHash, u.GivenName, u.Surname, u.Role, u.MustChangePassword, u.UpdatedAt, u.ID)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// DeleteUser removes a user record from the database.
func (s *Store) DeleteUser(ctx context.Context, id string) error {
	if strings.EqualFold(id, ProtectedUserID) {
		return errors.New("user " + ProtectedUserID + " is protected and cannot be deleted")
	}
	res, err := s.DB.ExecContext(ctx, "DELETE FROM users WHERE id = $1", id)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrNotFound
	}
	return nil
}
