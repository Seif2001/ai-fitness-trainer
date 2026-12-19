package trainer

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/anthropics/anthropic-sdk-go/v2/option"
)

func testProfile() Profile {
	age := 29
	return Profile{
		Name: "Sam", Age: &age, Goal: "Build muscle", Experience: "Beginner",
		DaysPerWeek: 3, PreferredDays: []int{1, 3, 5}, PreferredTime: "18:30",
		SessionMinutes: 60, Equipment: "Full gym", Diet: "No preference",
	}
}

// fakeClaude answers like the Messages API and records the last request body.
func fakeClaude(t *testing.T, reply map[string]any) (*Trainer, *map[string]any, *http.Header) {
	t.Helper()
	var got map[string]any
	var hdr http.Header
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		if err := json.Unmarshal(body, &got); err != nil {
			t.Errorf("request body: %v", err)
		}
		hdr = r.Header.Clone()
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(reply)
	}))
	t.Cleanup(srv.Close)
	tr := New(option.WithBaseURL(srv.URL), option.WithAPIKey("test"), option.WithMaxRetries(0))
	return tr, &got, &hdr
}

func message(stop string, text string) map[string]any {
	return map[string]any{
		"id": "msg_1", "type": "message", "role": "assistant", "model": "claude-opus-5-5",
		"stop_reason": stop,
		"content":     []any{map[string]any{"type": "text", "text": text}},
		"usage":       map[string]any{"input_tokens": 1, "output_tokens": 1},
	}
}

func TestWorkoutPlanRequestAndParse(t *testing.T) {
	plan := `{"title":"Starter","summary":"s","sessions":[{"dayOfWeek":1,"focus":"Full body","durationMinutes":60,"warmup":"w","exercises":[{"name":"Squat","sets":3,"reps":"8-10","restSeconds":90,"notes":""}],"cooldown":"c"}],"progression":"p","restDayAdvice":"r"}`
	tr, got, hdr := fakeClaude(t, message("end_turn", plan))

	out, err := tr.WorkoutPlan(context.Background(), "rex", testProfile(), "more legs")
	if err != nil {
		t.Fatal(err)
	}
	if out.Title != "Starter" || len(out.Sessions) != 1 || out.Sessions[0].Exercises[0].Name != "Squat" {
		t.Fatalf("parsed plan = %+v", out)
	}

	req := *got
	if req["model"] != "claude-opus-5-5" || req["fallbacks"] != "default" {
		t.Errorf("model/fallbacks = %v / %v", req["model"], req["fallbacks"])
	}
	if !strings.Contains(hdr.Get("anthropic-beta"), "server-side-fallback-2026-07-01") {
		t.Errorf("anthropic-beta = %q", hdr.Get("anthropic-beta"))
	}
	oc := req["output_config"].(map[string]any)
	format := oc["format"].(map[string]any)
	if oc["effort"] != "medium" || format["type"] != "json_schema" || format["schema"] == nil {
		t.Errorf("output_config = %v", oc)
	}
	system, _ := json.Marshal(req["system"])
	if !strings.Contains(string(system), "Sergeant Rex") {
		t.Errorf("system prompt lacks persona: %s", system)
	}
	user, _ := json.Marshal(req["messages"])
	for _, want := range []string{"exactly 3 sessions", "Preferred days: Monday, Wednesday, Friday", "more legs", "Age: 29"} {
		if !strings.Contains(string(user), want) {
			t.Errorf("prompt lacks %q: %s", want, user)
		}
	}
}

func TestChatRequest(t *testing.T) {
	tr, got, _ := fakeClaude(t, message("end_turn", " Let's go! "))
	history := []ChatMessage{
		{Role: "user", Content: "hi"},
		{Role: "assistant", Content: "hey"},
		{Role: "user", Content: "plan for today?"},
	}
	reply, err := tr.Chat(context.Background(), "leo", testProfile(), "Next session: Monday", history)
	if err != nil {
		t.Fatal(err)
	}
	if reply != "Let's go!" {
		t.Errorf("reply = %q", reply)
	}
	req := *got
	if cc, _ := req["cache_control"].(map[string]any); cc["type"] != "ephemeral" {
		t.Errorf("cache_control = %v", req["cache_control"])
	}
	if oc := req["output_config"].(map[string]any); oc["effort"] != "low" || oc["format"] != nil {
		t.Errorf("output_config = %v", oc)
	}
	msgs := req["messages"].([]any)
	if len(msgs) != 3 || msgs[1].(map[string]any)["role"] != "assistant" {
		t.Errorf("messages = %v", msgs)
	}
	system, _ := json.Marshal(req["system"])
	if !strings.Contains(string(system), "Next session: Monday") {
		t.Errorf("system lacks app context: %s", system)
	}
}

func TestRefusal(t *testing.T) {
	resp := message("refusal", "")
	resp["stop_details"] = map[string]any{"type": "refusal", "category": "cyber", "explanation": "no"}
	tr, _, _ := fakeClaude(t, resp)
	if _, err := tr.Chat(context.Background(), "maya", testProfile(), "", []ChatMessage{{Role: "user", Content: "x"}}); !errors.Is(err, ErrRefused) {
		t.Fatalf("chat err = %v, want ErrRefused", err)
	}
	if _, err := tr.Nudges(context.Background(), "maya", testProfile()); !errors.Is(err, ErrRefused) {
		t.Fatalf("nudges err = %v, want ErrRefused", err)
	}
}

func TestProfileValidate(t *testing.T) {
	p := testProfile()
	p.Diet = ""
	if err := p.Validate(); err != nil || p.Diet != "No preference" {
		t.Fatalf("valid profile: err=%v diet=%q", err, p.Diet)
	}
	p.DaysPerWeek = 9
	p.PreferredTime = "25:00"
	if err := p.Validate(); err == nil || !strings.Contains(err.Error(), "daysPerWeek") || !strings.Contains(err.Error(), "preferredTime") {
		t.Fatalf("invalid profile err = %v", err)
	}
}
