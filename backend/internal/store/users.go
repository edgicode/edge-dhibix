package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"
)

type User struct {
	ID            string    `json:"id"`
	CentralUserID *string   `json:"central_user_id,omitempty"`
	Username      string    `json:"username"`
	Email         string    `json:"email"`
	DisplayName   string    `json:"display_name"`
	GivenName     string    `json:"given_name"`
	Surname       string    `json:"surname"`
	Role          string    `json:"role"`
	Active        bool      `json:"active"`
	CreatedAt     time.Time `json:"created_at"`
	UpdatedAt     time.Time `json:"updated_at"`
}

const userCols = `id, central_user_id, username, email, display_name, given_name, surname, role, active, created_at, updated_at`

func scanUser(scanner interface{ Scan(...any) error }) (*User, error) {
	var u User
	var centralID sql.NullString
	err := scanner.Scan(
		&u.ID,
		&centralID,
		&u.Username,
		&u.Email,
		&u.DisplayName,
		&u.GivenName,
		&u.Surname,
		&u.Role,
		&u.Active,
		&u.CreatedAt,
		&u.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	if centralID.Valid {
		if trimmed := strings.TrimSpace(centralID.String); trimmed != "" {
			u.CentralUserID = &trimmed
		}
	}
	return &u, nil
}

func nullStringPtr(s *string) sql.NullString {
	if s == nil {
		return sql.NullString{}
	}
	trimmed := strings.TrimSpace(*s)
	if trimmed == "" {
		return sql.NullString{}
	}
	return sql.NullString{String: trimmed, Valid: true}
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

// GetUserByEmail retrieves a user by their email address (case-insensitive).
func (s *Store) GetUserByEmail(ctx context.Context, email string) (*User, error) {
	clean := strings.ToLower(strings.TrimSpace(email))
	if clean == "" {
		return nil, ErrNotFound
	}
	row := s.DB.QueryRowContext(ctx, `
		SELECT `+userCols+`
		FROM users
		WHERE LOWER(email) = $1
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

// GetUserByCentralID retrieves a user linked to a Edgicode Central user ID.
func (s *Store) GetUserByCentralID(ctx context.Context, centralID string) (*User, error) {
	clean := strings.TrimSpace(centralID)
	if clean == "" {
		return nil, ErrNotFound
	}
	row := s.DB.QueryRowContext(ctx, `
		SELECT `+userCols+`
		FROM users
		WHERE central_user_id = $1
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

// ResolveCentralUser looks up an authorized Dhibix user by Central user ID or email,
// binding central_user_id on first sign-in for email-invited users.
func (s *Store) ResolveCentralUser(ctx context.Context, centralID, email, displayName string) (*User, error) {
	cleanID := strings.TrimSpace(centralID)
	cleanEmail := strings.ToLower(strings.TrimSpace(email))
	cleanDisplay := strings.TrimSpace(displayName)

	u, err := s.GetUserByCentralID(ctx, cleanID)
	if err == nil {
		return u, nil
	}
	if !errors.Is(err, ErrNotFound) {
		return nil, err
	}
	if cleanEmail == "" {
		return nil, ErrNotFound
	}

	row := s.DB.QueryRowContext(ctx, `
		UPDATE users
		SET central_user_id = $1,
		    display_name = CASE WHEN $2 <> '' AND display_name = '' THEN $2 ELSE display_name END,
		    updated_at = now()
		WHERE LOWER(email) = $3
		  AND (central_user_id IS NULL OR central_user_id = '')
		RETURNING `+userCols,
		cleanID, cleanDisplay, cleanEmail,
	)
	linked, err := scanUser(row)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return linked, nil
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
			id, central_user_id, username, email, password_hash, display_name, given_name, surname, role, must_change_password, active, created_at, updated_at
		) VALUES ($1, $2, $3, $4, '', $5, $6, $7, $8, false, $9, $10, $11)
	`, u.ID, nullStringPtr(u.CentralUserID), u.Username, u.Email, u.DisplayName, u.GivenName, u.Surname, u.Role, u.Active, u.CreatedAt, u.UpdatedAt)
	return err
}

// ListUsers retrieves all registered users.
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
		SET central_user_id = $1, username = $2, email = $3, display_name = $4, given_name = $5, surname = $6, role = $7, active = $8, updated_at = $9
		WHERE id = $10
	`, nullStringPtr(u.CentralUserID), u.Username, u.Email, u.DisplayName, u.GivenName, u.Surname, u.Role, u.Active, u.UpdatedAt, u.ID)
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
