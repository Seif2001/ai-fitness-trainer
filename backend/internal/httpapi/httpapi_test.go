package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	"github.com/Seif2001/ai-fitness-trainer/backend/internal/db"
	"github.com/Seif2001/ai-fitness-trainer/backend/internal/store"
	"github.com/Seif2001/ai-fitness-trainer/backend/internal/trainer"
)

// fakeCoach stands in for Claude and records what it was asked.
type fakeCoach struct {
	lastPersona string
	lastHistory []trainer.ChatMessage
}

func (f *fakeCoach) WorkoutPlan(_ context.Context, persona string, p trainer.Profile, feedback string) (*trainer.WorkoutPlan, error) {
	f.lastPersona = persona
	return &trainer.WorkoutPlan{Title: "Plan for " + p.Name, Summary: feedback}, nil
}

func (f *fakeCoach) MealPlan(_ context.Context, persona string, _ trainer.Profile, _ string) (*trainer.MealPlan, error) {
	f.lastPersona = persona
	return &trainer.MealPlan{DailyCalories: 2400}, nil
}

func (f *fakeCoach) Nudges(_ context.Context, persona string, _ trainer.Profile) (*trainer.Nudges, error) {
	f.lastPersona = persona
	return &trainer.Nudges{Reminders: []string{"Go!"}}, nil
}

func (f *fakeCoach) Chat(_ context.Context, persona string, _ trainer.Profile, _ string, history []trainer.ChatMessage) (string, error) {
	f.lastPersona = persona
	f.lastHistory = history
	if history[len(history)-1].Content == "refuse" {
		return "", trainer.ErrRefused
	}
	return "reply to " + history[len(history)-1].Content, nil
}

// Run with TEST_DATABASE_URL pointing at an empty, throwaway database.
func setup(t *testing.T, secret string) (*httptest.Server, *fakeCoach) {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	pool, err := db.Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	if err := db.Migrate(ctx, pool); err != nil {
		t.Fatal(err)
	}
	// Migrations must be safe to run on every start.
	if err := db.Migrate(ctx, pool); err != nil {
		t.Fatal(err)
	}
	coach := &fakeCoach{}
	srv := httptest.NewServer(New(store.New(pool), coach, secret, slog.New(slog.NewTextHandler(io.Discard, nil))))
	t.Cleanup(srv.Close)
	return srv, coach
}

type client struct {
	t     *testing.T
	base  string
	token string
}

func (c *client) do(method, path string, body any, wantStatus int, out any) {
	c.t.Helper()
	var buf io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		buf = bytes.NewReader(b)
	}
	req, _ := http.NewRequest(method, c.base+path, buf)
	if c.token != "" {
		req.Header.Set("Authorization", "Bearer "+c.token)
	}
	req.Header.Set("x-app-secret", "s3cret")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		c.t.Fatal(err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != wantStatus {
		c.t.Fatalf("%s %s: status %d, want %d: %s", method, path, resp.StatusCode, wantStatus, raw)
	}
	if out != nil {
		if err := json.Unmarshal(raw, out); err != nil {
			c.t.Fatalf("%s %s: decode %s: %v", method, path, raw, err)
		}
	}
}

func register(t *testing.T, srv *httptest.Server) *client {
	c := &client{t: t, base: srv.URL}
	var auth struct{ UserID, Token string }
	c.do("POST", "/v1/auth/device", nil, http.StatusCreated, &auth)
	if auth.Token == "" || auth.UserID == "" {
		t.Fatalf("auth = %+v", auth)
	}
	c.token = auth.Token
	return c
}

var profile = map[string]any{
	"name": "Sam", "goal": "Build muscle", "experience": "Beginner", "daysPerWeek": 3,
	"preferredDays": []int{1, 3, 5}, "preferredTime": "18:30", "sessionMinutes": 60,
	"equipment": "Full gym", "injuries": "", "diet": "", "allergies": "", "notes": "",
}

func TestEndToEnd(t *testing.T) {
	srv, coach := setup(t, "s3cret")

	// Registration needs the app secret.
	req, _ := http.NewRequest("POST", srv.URL+"/v1/auth/device", nil)
	if resp, _ := http.DefaultClient.Do(req); resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("register without secret: %d", resp.StatusCode)
	}
	c := register(t, srv)
	other := register(t, srv)

	(&client{t: t, base: srv.URL, token: "nope"}).do("GET", "/v1/me", nil, http.StatusUnauthorized, nil)

	// Plans need a profile first.
	c.do("POST", "/v1/workout-plan", map[string]any{}, http.StatusBadRequest, nil)
	c.do("PUT", "/v1/me", map[string]any{"personaId": "nobody"}, http.StatusBadRequest, nil)
	bad := map[string]any{}
	for k, v := range profile {
		bad[k] = v
	}
	bad["daysPerWeek"] = 12
	c.do("PUT", "/v1/me", map[string]any{"profile": bad}, http.StatusBadRequest, nil)

	var me store.User
	c.do("PUT", "/v1/me", map[string]any{"personaId": "rex", "profile": profile}, http.StatusOK, &me)
	if me.PersonaID != "rex" || me.Profile == nil || me.Profile.Diet != "No preference" {
		t.Fatalf("me = %+v", me)
	}

	// A plan request can switch persona on the way.
	var plan trainer.WorkoutPlan
	c.do("POST", "/v1/workout-plan", map[string]any{"personaId": "nadia", "feedback": "more legs"}, http.StatusOK, &plan)
	if plan.Title != "Plan for Sam" || coach.lastPersona != "nadia" {
		t.Fatalf("plan = %+v persona = %s", plan, coach.lastPersona)
	}
	var saved store.SavedPlan
	c.do("GET", "/v1/workout-plan", nil, http.StatusOK, &saved)
	if saved.PersonaID != "nadia" {
		t.Fatalf("saved = %+v", saved)
	}
	other.do("GET", "/v1/workout-plan", nil, http.StatusNotFound, nil)
	c.do("POST", "/v1/meal-plan", map[string]any{}, http.StatusOK, nil)
	c.do("POST", "/v1/nudges", map[string]any{}, http.StatusOK, nil)

	// Chat keeps history on the server.
	var reply struct{ Reply string }
	c.do("POST", "/v1/chat", map[string]any{"message": "hello"}, http.StatusOK, &reply)
	c.do("POST", "/v1/chat", map[string]any{"message": "and now?", "context": "Today: legs"}, http.StatusOK, &reply)
	if reply.Reply != "reply to and now?" || len(coach.lastHistory) != 3 || coach.lastHistory[1].Role != "assistant" {
		t.Fatalf("reply = %q history = %+v", reply.Reply, coach.lastHistory)
	}
	c.do("POST", "/v1/chat", map[string]any{"message": "refuse"}, http.StatusUnprocessableEntity, nil)
	var chat struct{ Messages []store.StoredMessage }
	c.do("GET", "/v1/chat", nil, http.StatusOK, &chat)
	if len(chat.Messages) != 4 || chat.Messages[0].Content != "hello" {
		t.Fatalf("chat = %+v", chat.Messages)
	}
	c.do("DELETE", "/v1/chat", nil, http.StatusNoContent, nil)
	c.do("GET", "/v1/chat", nil, http.StatusOK, &chat)
	if len(chat.Messages) != 0 {
		t.Fatalf("chat after clear = %+v", chat.Messages)
	}

	// Check-ins: verified only inside the gym radius, and resending is harmless.
	c.do("PUT", "/v1/me/gym", map[string]any{"name": "Gold's", "latitude": 30.0444, "longitude": 31.2357, "radius": 10}, http.StatusBadRequest, nil)
	c.do("PUT", "/v1/me/gym", map[string]any{"name": "Gold's", "latitude": 30.0444, "longitude": 31.2357, "radius": 150}, http.StatusOK, nil)
	checkIns := map[string]any{"checkIns": []map[string]any{
		{"day": "2026-12-14", "at": "2026-12-14T16:30:00Z", "latitude": 30.0450, "longitude": 31.2360}, // ~70 m away
		{"day": "2026-12-15", "at": "2026-12-15T16:30:00Z", "latitude": 30.0600, "longitude": 31.2357}, // ~1.7 km away
		{"day": "2026-12-16", "at": "2026-12-16T16:30:00Z"},                                            // no position
	}}
	var added struct{ Added int }
	c.do("POST", "/v1/check-ins", checkIns, http.StatusOK, &added)
	if added.Added != 3 {
		t.Fatalf("added = %d", added.Added)
	}
	c.do("POST", "/v1/check-ins", checkIns, http.StatusOK, &added)
	if added.Added != 0 {
		t.Fatalf("re-added = %d", added.Added)
	}
	c.do("POST", "/v1/check-ins", map[string]any{"checkIns": []map[string]any{{"day": "14/12/2026", "at": "2026-12-14T16:30:00Z"}}}, http.StatusBadRequest, nil)
	var list struct{ CheckIns []store.CheckIn }
	c.do("GET", "/v1/check-ins?since=2026-12-01", nil, http.StatusOK, &list)
	if len(list.CheckIns) != 3 || !list.CheckIns[0].Verified || list.CheckIns[1].Verified || list.CheckIns[2].Verified {
		t.Fatalf("check-ins = %+v", list.CheckIns)
	}

	c.do("GET", "/v1/me", nil, http.StatusOK, &me)
	if me.Gym == nil || me.Gym.RadiusM != 150 {
		t.Fatalf("me.gym = %+v", me.Gym)
	}

	// Deleting the account removes everything and revokes the token.
	c.do("DELETE", "/v1/me", nil, http.StatusNoContent, nil)
	c.do("GET", "/v1/me", nil, http.StatusUnauthorized, nil)
	other.do("GET", "/v1/me", nil, http.StatusOK, nil)
}

func TestDistance(t *testing.T) {
	// Cairo Tower to the Egyptian Museum is about 1 km.
	d := store.DistanceMeters(30.0459, 31.2243, 30.0478, 31.2336)
	if d < 800 || d > 1200 {
		t.Fatalf("distance = %.0f m", d)
	}
}
