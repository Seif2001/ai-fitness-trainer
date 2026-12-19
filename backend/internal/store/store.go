// Package store holds every Postgres query the API runs.
package store

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"math"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/Seif2001/ai-fitness-trainer/backend/internal/trainer"
)

var ErrNotFound = errors.New("not found")

type Store struct {
	db *pgxpool.Pool
}

func New(db *pgxpool.Pool) *Store { return &Store{db: db} }

func hashToken(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}

// ---- Users

type User struct {
	ID        string           `json:"id"`
	PersonaID string           `json:"personaId,omitempty"`
	Profile   *trainer.Profile `json:"profile,omitempty"`
	Gym       *Gym             `json:"gym,omitempty"`
	CreatedAt time.Time        `json:"createdAt"`
}

// CreateUser makes an anonymous device account that authenticates with token.
func (s *Store) CreateUser(ctx context.Context, token string) (string, error) {
	var id string
	err := s.db.QueryRow(ctx,
		`INSERT INTO users (token_hash) VALUES ($1) RETURNING id`, hashToken(token)).Scan(&id)
	return id, err
}

// UserIDForToken returns the account a bearer token belongs to.
func (s *Store) UserIDForToken(ctx context.Context, token string) (string, error) {
	var id string
	err := s.db.QueryRow(ctx, `SELECT id FROM users WHERE token_hash = $1`, hashToken(token)).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrNotFound
	}
	return id, err
}

func (s *Store) GetUser(ctx context.Context, userID string) (*User, error) {
	u := User{ID: userID}
	var persona *string
	var profile []byte
	err := s.db.QueryRow(ctx,
		`SELECT persona_id, profile, created_at FROM users WHERE id = $1`, userID).
		Scan(&persona, &profile, &u.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if persona != nil {
		u.PersonaID = *persona
	}
	if profile != nil {
		u.Profile = new(trainer.Profile)
		if err := json.Unmarshal(profile, u.Profile); err != nil {
			return nil, err
		}
	}
	gym, err := s.GetGym(ctx, userID)
	if err != nil && !errors.Is(err, ErrNotFound) {
		return nil, err
	}
	u.Gym = gym
	return &u, nil
}

// UpdateUser sets the persona and/or profile; a nil argument leaves that field as is.
func (s *Store) UpdateUser(ctx context.Context, userID string, personaID *string, profile *trainer.Profile) error {
	var profileJSON []byte
	if profile != nil {
		var err error
		if profileJSON, err = json.Marshal(profile); err != nil {
			return err
		}
	}
	_, err := s.db.Exec(ctx, `
		UPDATE users SET
			persona_id = COALESCE($2, persona_id),
			profile    = COALESCE($3::jsonb, profile),
			updated_at = now()
		WHERE id = $1`, userID, personaID, profileJSON)
	return err
}

// DeleteUser removes the account and, through ON DELETE CASCADE, all its data.
func (s *Store) DeleteUser(ctx context.Context, userID string) error {
	_, err := s.db.Exec(ctx, `DELETE FROM users WHERE id = $1`, userID)
	return err
}

// ---- Gym

type Gym struct {
	Name      string  `json:"name"`
	Latitude  float64 `json:"latitude"`
	Longitude float64 `json:"longitude"`
	RadiusM   int     `json:"radius"`
}

func (s *Store) GetGym(ctx context.Context, userID string) (*Gym, error) {
	var g Gym
	err := s.db.QueryRow(ctx,
		`SELECT name, latitude, longitude, radius_m FROM gyms WHERE user_id = $1`, userID).
		Scan(&g.Name, &g.Latitude, &g.Longitude, &g.RadiusM)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return &g, err
}

func (s *Store) PutGym(ctx context.Context, userID string, g Gym) error {
	_, err := s.db.Exec(ctx, `
		INSERT INTO gyms (user_id, name, latitude, longitude, radius_m) VALUES ($1, $2, $3, $4, $5)
		ON CONFLICT (user_id) DO UPDATE SET
			name = EXCLUDED.name, latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude,
			radius_m = EXCLUDED.radius_m, updated_at = now()`,
		userID, g.Name, g.Latitude, g.Longitude, g.RadiusM)
	return err
}

func (s *Store) DeleteGym(ctx context.Context, userID string) error {
	_, err := s.db.Exec(ctx, `DELETE FROM gyms WHERE user_id = $1`, userID)
	return err
}

// ---- Plans and nudges

type SavedPlan struct {
	PersonaID string          `json:"personaId"`
	Plan      json.RawMessage `json:"plan"`
	CreatedAt time.Time       `json:"createdAt"`
}

// planTable maps a plan kind to its table; only these two names ever reach SQL.
var planTable = map[string]string{"workout": "workout_plans", "meal": "meal_plans"}

func (s *Store) SavePlan(ctx context.Context, kind, userID, personaID, feedback string, plan any) (time.Time, error) {
	body, err := json.Marshal(plan)
	if err != nil {
		return time.Time{}, err
	}
	var at time.Time
	err = s.db.QueryRow(ctx,
		`INSERT INTO `+planTable[kind]+` (user_id, persona_id, feedback, plan) VALUES ($1, $2, $3, $4) RETURNING created_at`,
		userID, personaID, feedback, body).Scan(&at)
	return at, err
}

func (s *Store) LatestPlan(ctx context.Context, kind, userID string) (*SavedPlan, error) {
	var p SavedPlan
	err := s.db.QueryRow(ctx,
		`SELECT persona_id, plan, created_at FROM `+planTable[kind]+` WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1`,
		userID).Scan(&p.PersonaID, &p.Plan, &p.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return &p, err
}

func (s *Store) SaveNudges(ctx context.Context, userID, personaID string, n *trainer.Nudges) error {
	body, err := json.Marshal(n)
	if err != nil {
		return err
	}
	_, err = s.db.Exec(ctx, `
		INSERT INTO nudges (user_id, persona_id, nudges) VALUES ($1, $2, $3)
		ON CONFLICT (user_id) DO UPDATE SET
			persona_id = EXCLUDED.persona_id, nudges = EXCLUDED.nudges, updated_at = now()`,
		userID, personaID, body)
	return err
}

// ---- Chat

type StoredMessage struct {
	Role      string    `json:"role"`
	Content   string    `json:"content"`
	PersonaID string    `json:"personaId"`
	CreatedAt time.Time `json:"createdAt"`
}

// RecentChat returns up to limit messages, oldest first.
func (s *Store) RecentChat(ctx context.Context, userID string, limit int) ([]StoredMessage, error) {
	rows, err := s.db.Query(ctx, `
		SELECT role, content, persona_id, created_at FROM (
			SELECT id, role, content, persona_id, created_at FROM chat_messages
			WHERE user_id = $1 ORDER BY id DESC LIMIT $2
		) recent ORDER BY id`, userID, limit)
	if err != nil {
		return nil, err
	}
	msgs, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (StoredMessage, error) {
		var m StoredMessage
		err := r.Scan(&m.Role, &m.Content, &m.PersonaID, &m.CreatedAt)
		return m, err
	})
	if msgs == nil {
		msgs = []StoredMessage{}
	}
	return msgs, err
}

// AddChatTurn stores the user's message and the trainer's reply together.
func (s *Store) AddChatTurn(ctx context.Context, userID, personaID, userText, reply string) error {
	_, err := s.db.Exec(ctx, `
		INSERT INTO chat_messages (user_id, persona_id, role, content)
		VALUES ($1, $2, 'user', $3), ($1, $2, 'assistant', $4)`,
		userID, personaID, userText, reply)
	return err
}

func (s *Store) ClearChat(ctx context.Context, userID string) error {
	_, err := s.db.Exec(ctx, `DELETE FROM chat_messages WHERE user_id = $1`, userID)
	return err
}

// ---- Check-ins

type CheckIn struct {
	Day       string    `json:"day"` // YYYY-MM-DD in the user's local time
	At        time.Time `json:"at"`
	Latitude  *float64  `json:"latitude,omitempty"`
	Longitude *float64  `json:"longitude,omitempty"`
	Verified  bool      `json:"verified"`
}

// AddCheckIns records visits, marking each verified when its position is inside
// the saved gym's radius. A day that already has a check-in is left alone, so
// the app can resend its whole history safely. It returns how many were new.
func (s *Store) AddCheckIns(ctx context.Context, userID string, checkIns []CheckIn) (int, error) {
	gym, err := s.GetGym(ctx, userID)
	if err != nil && !errors.Is(err, ErrNotFound) {
		return 0, err
	}
	batch := &pgx.Batch{}
	for _, c := range checkIns {
		verified := gym != nil && c.Latitude != nil && c.Longitude != nil &&
			DistanceMeters(gym.Latitude, gym.Longitude, *c.Latitude, *c.Longitude) <= float64(gym.RadiusM)
		batch.Queue(`
			INSERT INTO check_ins (user_id, day, checked_in_at, latitude, longitude, verified)
			VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (user_id, day) DO NOTHING`,
			userID, c.Day, c.At, c.Latitude, c.Longitude, verified)
	}
	results := s.db.SendBatch(ctx, batch)
	defer results.Close()
	added := 0
	for range checkIns {
		tag, err := results.Exec()
		if err != nil {
			return added, err
		}
		added += int(tag.RowsAffected())
	}
	return added, nil
}

func (s *Store) ListCheckIns(ctx context.Context, userID string, since string) ([]CheckIn, error) {
	rows, err := s.db.Query(ctx, `
		SELECT to_char(day, 'YYYY-MM-DD'), checked_in_at, latitude, longitude, verified
		FROM check_ins WHERE user_id = $1 AND day >= $2::date ORDER BY day`, userID, since)
	if err != nil {
		return nil, err
	}
	list, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (CheckIn, error) {
		var c CheckIn
		err := r.Scan(&c.Day, &c.At, &c.Latitude, &c.Longitude, &c.Verified)
		return c, err
	})
	if list == nil {
		list = []CheckIn{}
	}
	return list, err
}

// DistanceMeters is the great-circle distance between two points (haversine).
func DistanceMeters(lat1, lon1, lat2, lon2 float64) float64 {
	const r = 6371000.0
	rad := math.Pi / 180
	dLat := (lat2 - lat1) * rad
	dLon := (lon2 - lon1) * rad
	a := math.Sin(dLat/2)*math.Sin(dLat/2) +
		math.Cos(lat1*rad)*math.Cos(lat2*rad)*math.Sin(dLon/2)*math.Sin(dLon/2)
	return 2 * r * math.Asin(math.Sqrt(a))
}
