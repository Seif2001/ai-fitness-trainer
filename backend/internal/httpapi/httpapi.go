// Package httpapi serves the JSON API the Expo app talks to.
package httpapi

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/anthropics/anthropic-sdk-go/v2"

	"github.com/Seif2001/ai-fitness-trainer/backend/internal/store"
	"github.com/Seif2001/ai-fitness-trainer/backend/internal/trainer"
)

// chatHistory is how many stored messages are sent to Claude with each new one.
const chatHistory = 40

// Coach is what the API needs from the AI trainer (an interface so tests can fake it).
type Coach interface {
	WorkoutPlan(ctx context.Context, personaID string, p trainer.Profile, feedback string) (*trainer.WorkoutPlan, error)
	MealPlan(ctx context.Context, personaID string, p trainer.Profile, feedback string) (*trainer.MealPlan, error)
	Nudges(ctx context.Context, personaID string, p trainer.Profile) (*trainer.Nudges, error)
	Chat(ctx context.Context, personaID string, p trainer.Profile, appContext string, history []trainer.ChatMessage) (string, error)
}

type Server struct {
	store *store.Store
	coach Coach
	// appSecret, when set, must be sent in x-app-secret to create an account.
	appSecret string
	log       *slog.Logger
}

func New(st *store.Store, coach Coach, appSecret string, log *slog.Logger) http.Handler {
	s := &Server{store: st, coach: coach, appSecret: appSecret, log: log}
	mux := http.NewServeMux()

	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
	})
	mux.HandleFunc("GET /v1/personas", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, trainer.Personas())
	})
	mux.HandleFunc("POST /v1/auth/device", s.registerDevice)

	authed := func(pattern string, h func(http.ResponseWriter, *http.Request, string)) {
		mux.HandleFunc(pattern, s.requireUser(h))
	}
	authed("GET /v1/me", s.getMe)
	authed("PUT /v1/me", s.putMe)
	authed("DELETE /v1/me", s.deleteMe)
	authed("PUT /v1/me/gym", s.putGym)
	authed("DELETE /v1/me/gym", s.deleteGym)
	authed("GET /v1/workout-plan", s.latestPlan("workout"))
	authed("POST /v1/workout-plan", s.newWorkoutPlan)
	authed("GET /v1/meal-plan", s.latestPlan("meal"))
	authed("POST /v1/meal-plan", s.newMealPlan)
	authed("POST /v1/nudges", s.newNudges)
	authed("GET /v1/chat", s.getChat)
	authed("POST /v1/chat", s.postChat)
	authed("DELETE /v1/chat", s.deleteChat)
	authed("GET /v1/check-ins", s.getCheckIns)
	authed("POST /v1/check-ins", s.postCheckIns)

	return s.withCommon(mux)
}

// withCommon adds CORS (for the Expo web build), a body size limit and access logs.
func (s *Server) withCommon(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		h := w.Header()
		h.Set("Access-Control-Allow-Origin", "*")
		h.Set("Access-Control-Allow-Headers", "Authorization, Content-Type, x-app-secret")
		h.Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, 256<<10)
		rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(rec, r)
		s.log.Info("request", "method", r.Method, "path", r.URL.Path, "status", rec.status, "ms", time.Since(start).Milliseconds())
	})
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (r *statusRecorder) WriteHeader(code int) {
	r.status = code
	r.ResponseWriter.WriteHeader(code)
}

// ---- Auth

func (s *Server) registerDevice(w http.ResponseWriter, r *http.Request) {
	if s.appSecret != "" && subtle.ConstantTimeCompare([]byte(r.Header.Get("x-app-secret")), []byte(s.appSecret)) != 1 {
		writeError(w, http.StatusUnauthorized, "Missing or wrong app secret")
		return
	}
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		s.fail(w, err)
		return
	}
	token := base64.RawURLEncoding.EncodeToString(buf)
	id, err := s.store.CreateUser(r.Context(), token)
	if err != nil {
		s.fail(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]string{"userId": id, "token": token})
}

func (s *Server) requireUser(h func(http.ResponseWriter, *http.Request, string)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		if !ok || token == "" {
			writeError(w, http.StatusUnauthorized, "Missing bearer token")
			return
		}
		userID, err := s.store.UserIDForToken(r.Context(), token)
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusUnauthorized, "Unknown token")
			return
		}
		if err != nil {
			s.fail(w, err)
			return
		}
		h(w, r, userID)
	}
}

// ---- Account

func (s *Server) getMe(w http.ResponseWriter, r *http.Request, userID string) {
	u, err := s.store.GetUser(r.Context(), userID)
	if err != nil {
		s.fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, u)
}

type meUpdate struct {
	PersonaID *string          `json:"personaId"`
	Profile   *trainer.Profile `json:"profile"`
}

// apply validates and saves an optional persona/profile change, then returns
// the persona and profile to use for an AI call.
func (s *Server) apply(ctx context.Context, userID string, upd meUpdate) (string, *trainer.Profile, error) {
	if upd.PersonaID != nil && !trainer.ValidPersona(*upd.PersonaID) {
		return "", nil, badRequest("Unknown personaId")
	}
	if upd.Profile != nil {
		if err := upd.Profile.Validate(); err != nil {
			return "", nil, badRequest(err.Error())
		}
	}
	if upd.PersonaID != nil || upd.Profile != nil {
		if err := s.store.UpdateUser(ctx, userID, upd.PersonaID, upd.Profile); err != nil {
			return "", nil, err
		}
	}
	u, err := s.store.GetUser(ctx, userID)
	if err != nil {
		return "", nil, err
	}
	persona := u.PersonaID
	if persona == "" {
		persona = "maya"
	}
	return persona, u.Profile, nil
}

func (s *Server) putMe(w http.ResponseWriter, r *http.Request, userID string) {
	var upd meUpdate
	if !s.decode(w, r, &upd) {
		return
	}
	if _, _, err := s.apply(r.Context(), userID, upd); err != nil {
		s.fail(w, err)
		return
	}
	s.getMe(w, r, userID)
}

func (s *Server) deleteMe(w http.ResponseWriter, r *http.Request, userID string) {
	if err := s.store.DeleteUser(r.Context(), userID); err != nil {
		s.fail(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) putGym(w http.ResponseWriter, r *http.Request, userID string) {
	var g store.Gym
	if !s.decode(w, r, &g) {
		return
	}
	switch {
	case strings.TrimSpace(g.Name) == "" || len(g.Name) > 120:
		s.fail(w, badRequest("name: required, at most 120 characters"))
		return
	case g.Latitude < -90 || g.Latitude > 90 || g.Longitude < -180 || g.Longitude > 180:
		s.fail(w, badRequest("latitude/longitude out of range"))
		return
	case g.RadiusM < 50 || g.RadiusM > 1000:
		s.fail(w, badRequest("radius: between 50 and 1000 meters"))
		return
	}
	if err := s.store.PutGym(r.Context(), userID, g); err != nil {
		s.fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, g)
}

func (s *Server) deleteGym(w http.ResponseWriter, r *http.Request, userID string) {
	if err := s.store.DeleteGym(r.Context(), userID); err != nil {
		s.fail(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ---- AI plans

type planRequest struct {
	meUpdate
	Feedback string `json:"feedback"`
}

// prepare decodes a request that may carry a new persona/profile and checks a
// profile exists before calling Claude.
func (s *Server) prepare(w http.ResponseWriter, r *http.Request, userID string, req *planRequest) (string, *trainer.Profile, bool) {
	if !s.decode(w, r, req) {
		return "", nil, false
	}
	if len(req.Feedback) > 500 {
		s.fail(w, badRequest("feedback: at most 500 characters"))
		return "", nil, false
	}
	persona, profile, err := s.apply(r.Context(), userID, req.meUpdate)
	if err == nil && profile == nil {
		err = badRequest("Set a profile first (PUT /v1/me)")
	}
	if err != nil {
		s.fail(w, err)
		return "", nil, false
	}
	return persona, profile, true
}

func (s *Server) newWorkoutPlan(w http.ResponseWriter, r *http.Request, userID string) {
	var req planRequest
	persona, profile, ok := s.prepare(w, r, userID, &req)
	if !ok {
		return
	}
	plan, err := s.coach.WorkoutPlan(r.Context(), persona, *profile, req.Feedback)
	if err == nil {
		_, err = s.store.SavePlan(r.Context(), "workout", userID, persona, req.Feedback, plan)
	}
	if err != nil {
		s.fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, plan)
}

func (s *Server) newMealPlan(w http.ResponseWriter, r *http.Request, userID string) {
	var req planRequest
	persona, profile, ok := s.prepare(w, r, userID, &req)
	if !ok {
		return
	}
	plan, err := s.coach.MealPlan(r.Context(), persona, *profile, req.Feedback)
	if err == nil {
		_, err = s.store.SavePlan(r.Context(), "meal", userID, persona, req.Feedback, plan)
	}
	if err != nil {
		s.fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, plan)
}

func (s *Server) latestPlan(kind string) func(http.ResponseWriter, *http.Request, string) {
	return func(w http.ResponseWriter, r *http.Request, userID string) {
		p, err := s.store.LatestPlan(r.Context(), kind, userID)
		if err != nil {
			s.fail(w, err)
			return
		}
		writeJSON(w, http.StatusOK, p)
	}
}

func (s *Server) newNudges(w http.ResponseWriter, r *http.Request, userID string) {
	var req planRequest
	persona, profile, ok := s.prepare(w, r, userID, &req)
	if !ok {
		return
	}
	n, err := s.coach.Nudges(r.Context(), persona, *profile)
	if err == nil {
		err = s.store.SaveNudges(r.Context(), userID, persona, n)
	}
	if err != nil {
		s.fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, n)
}

// ---- Chat

type chatRequest struct {
	meUpdate
	Context string `json:"context"`
	Message string `json:"message"`
}

func (s *Server) postChat(w http.ResponseWriter, r *http.Request, userID string) {
	var req chatRequest
	if !s.decode(w, r, &req) {
		return
	}
	req.Message = strings.TrimSpace(req.Message)
	switch {
	case req.Message == "" || len(req.Message) > 4000:
		s.fail(w, badRequest("message: required, at most 4000 characters"))
		return
	case len(req.Context) > 8000:
		s.fail(w, badRequest("context: at most 8000 characters"))
		return
	}
	persona, profile, err := s.apply(r.Context(), userID, req.meUpdate)
	if err == nil && profile == nil {
		err = badRequest("Set a profile first (PUT /v1/me)")
	}
	if err != nil {
		s.fail(w, err)
		return
	}
	stored, err := s.store.RecentChat(r.Context(), userID, chatHistory)
	if err != nil {
		s.fail(w, err)
		return
	}
	// Claude needs the conversation to start with a user turn.
	for len(stored) > 0 && stored[0].Role != "user" {
		stored = stored[1:]
	}
	history := make([]trainer.ChatMessage, 0, len(stored)+1)
	for _, m := range stored {
		history = append(history, trainer.ChatMessage{Role: m.Role, Content: m.Content})
	}
	history = append(history, trainer.ChatMessage{Role: "user", Content: req.Message})

	reply, err := s.coach.Chat(r.Context(), persona, *profile, req.Context, history)
	if err == nil {
		err = s.store.AddChatTurn(r.Context(), userID, persona, req.Message, reply)
	}
	if err != nil {
		s.fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"reply": reply})
}

func (s *Server) getChat(w http.ResponseWriter, r *http.Request, userID string) {
	msgs, err := s.store.RecentChat(r.Context(), userID, 200)
	if err != nil {
		s.fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"messages": msgs})
}

func (s *Server) deleteChat(w http.ResponseWriter, r *http.Request, userID string) {
	if err := s.store.ClearChat(r.Context(), userID); err != nil {
		s.fail(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ---- Check-ins

var dayPattern = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)

func (s *Server) postCheckIns(w http.ResponseWriter, r *http.Request, userID string) {
	var req struct {
		CheckIns []store.CheckIn `json:"checkIns"`
	}
	if !s.decode(w, r, &req) {
		return
	}
	if len(req.CheckIns) == 0 || len(req.CheckIns) > 1000 {
		s.fail(w, badRequest("checkIns: between 1 and 1000 entries"))
		return
	}
	for _, c := range req.CheckIns {
		if _, err := time.Parse(time.DateOnly, c.Day); err != nil || !dayPattern.MatchString(c.Day) {
			s.fail(w, badRequest("day: YYYY-MM-DD"))
			return
		}
		if c.At.IsZero() {
			s.fail(w, badRequest("at: required timestamp"))
			return
		}
		if (c.Latitude == nil) != (c.Longitude == nil) {
			s.fail(w, badRequest("latitude and longitude go together"))
			return
		}
	}
	added, err := s.store.AddCheckIns(r.Context(), userID, req.CheckIns)
	if err != nil {
		s.fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]int{"added": added})
}

func (s *Server) getCheckIns(w http.ResponseWriter, r *http.Request, userID string) {
	since := r.URL.Query().Get("since")
	if since == "" {
		since = time.Now().AddDate(0, 0, -90).Format(time.DateOnly)
	} else if _, err := time.Parse(time.DateOnly, since); err != nil {
		s.fail(w, badRequest("since: YYYY-MM-DD"))
		return
	}
	list, err := s.store.ListCheckIns(r.Context(), userID, since)
	if err != nil {
		s.fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"checkIns": list})
}

// ---- Helpers

type httpError struct {
	status int
	msg    string
}

func (e *httpError) Error() string { return e.msg }

func badRequest(msg string) error { return &httpError{http.StatusBadRequest, msg} }

func (s *Server) decode(w http.ResponseWriter, r *http.Request, dst any) bool {
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		writeError(w, http.StatusBadRequest, fmt.Sprintf("Invalid JSON body: %v", err))
		return false
	}
	return true
}

// fail maps an error to a status code and a message that is safe to show.
func (s *Server) fail(w http.ResponseWriter, err error) {
	var he *httpError
	var apiErr *anthropic.Error
	switch {
	case errors.As(err, &he):
		writeError(w, he.status, he.msg)
	case errors.Is(err, store.ErrNotFound):
		writeError(w, http.StatusNotFound, "Not found")
	case errors.Is(err, trainer.ErrRefused):
		writeError(w, http.StatusUnprocessableEntity, "Your trainer can't help with that request. Try rephrasing it.")
	case errors.As(err, &apiErr):
		s.log.Error("claude api error", "status", apiErr.StatusCode, "err", err)
		switch apiErr.StatusCode {
		case http.StatusTooManyRequests, 529:
			writeError(w, http.StatusServiceUnavailable, "Your trainer is busy. Try again in a minute.")
		case http.StatusUnauthorized, http.StatusForbidden:
			writeError(w, http.StatusInternalServerError, "The server's Claude API key is missing or invalid.")
		default:
			writeError(w, http.StatusBadGateway, "Your trainer couldn't answer. Try again.")
		}
	case errors.Is(err, context.Canceled):
		writeError(w, 499, "Request cancelled")
	default:
		s.log.Error("internal error", "err", err)
		writeError(w, http.StatusInternalServerError, "Something went wrong")
	}
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}
