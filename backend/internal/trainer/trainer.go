package trainer

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/anthropics/anthropic-sdk-go/v2"
	"github.com/anthropics/anthropic-sdk-go/v2/option"
)

const model = anthropic.Model("claude-opus-5-5")

// Trainer talks to Claude on behalf of a persona.
type Trainer struct {
	client anthropic.Client
}

// New reads ANTHROPIC_API_KEY (or an `ant auth login` profile) from the environment.
func New(opts ...option.RequestOption) *Trainer {
	return &Trainer{client: anthropic.NewClient(opts...)}
}

var dayNames = []string{"Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"}

func describeProfile(p Profile) string {
	var lines []string
	add := func(ok bool, format string, args ...any) {
		if ok {
			lines = append(lines, fmt.Sprintf(format, args...))
		}
	}
	add(p.Name != "", "Name: %s", p.Name)
	add(p.Age != nil, "Age: %d", deref(p.Age))
	add(p.Sex != "", "Sex: %s", p.Sex)
	add(p.HeightCm != nil, "Height: %g cm", deref(p.HeightCm))
	add(p.WeightKg != nil, "Weight: %g kg", deref(p.WeightKg))
	add(true, "Goal: %s", p.Goal)
	add(true, "Experience: %s", p.Experience)
	add(true, "Wants to train %d days/week, about %d min per session, around %s", p.DaysPerWeek, p.SessionMinutes, p.PreferredTime)
	if len(p.PreferredDays) > 0 {
		names := make([]string, 0, len(p.PreferredDays))
		for _, d := range p.PreferredDays {
			if d >= 0 && d < len(dayNames) {
				names = append(names, dayNames[d])
			}
		}
		add(true, "Preferred days: %s", strings.Join(names, ", "))
	}
	add(true, "Equipment: %s", p.Equipment)
	add(p.Injuries != "", "Injuries / limitations: %s", p.Injuries)
	add(true, "Diet: %s", p.Diet)
	add(p.Allergies != "", "Allergies: %s", p.Allergies)
	add(p.Notes != "", "Other notes: %s", p.Notes)
	return strings.Join(lines, "\n")
}

func deref[T any](v *T) T {
	var zero T
	if v == nil {
		return zero
	}
	return *v
}

func systemPrompt(personaID string) string {
	p := GetPersona(personaID)
	return strings.Join([]string{
		fmt.Sprintf("You are %s, a personal fitness trainer inside a mobile fitness app. %s", p.Name, p.voice),
		"Stay in character, but always give safe, sound training and nutrition guidance.",
		"You are not a doctor or dietitian: for pain, injuries, medical conditions, pregnancy or disordered eating, encourage the user to see a qualified professional, and never recommend extreme calorie deficits or unsafe supplements.",
	}, "\n\n")
}

func joinNonEmpty(parts ...string) string {
	out := parts[:0:0]
	for _, p := range parts {
		if p != "" {
			out = append(out, p)
		}
	}
	return strings.Join(out, "\n\n")
}

// baseParams holds what every request shares: the model, and server-side
// fallback so a safety decline is retried on Anthropic's recommended model.
func baseParams(system string, effort anthropic.BetaOutputConfigEffort) anthropic.BetaMessageNewParams {
	return anthropic.BetaMessageNewParams{
		Model:        model,
		MaxTokens:    16000,
		Betas:        []anthropic.AnthropicBeta{anthropic.AnthropicBetaServerSideFallback2026_07_01},
		Fallbacks:    anthropic.BetaFallbacksParamOfDefault(),
		OutputConfig: anthropic.BetaOutputConfigParam{Effort: effort},
		System:       []anthropic.BetaTextBlockParam{{Text: system}},
	}
}

func refusal(resp *anthropic.BetaMessage) error {
	if resp.StopReason != anthropic.BetaStopReasonRefusal {
		return nil
	}
	if msg := resp.StopDetails.Explanation; msg != "" {
		return fmt.Errorf("%w: %s", ErrRefused, msg)
	}
	return ErrRefused
}

// generate asks Claude for a structured object shaped like T.
func generate[T any](ctx context.Context, t *Trainer, personaID, prompt string) (*T, error) {
	out := new(T)
	params := baseParams(systemPrompt(personaID), anthropic.BetaOutputConfigEffortMedium)
	params.OutputConfig.Format = anthropic.BetaJSONOutputFormatParam{Schema: out}
	params.Messages = []anthropic.BetaMessageParam{
		anthropic.NewBetaUserMessage(anthropic.NewBetaTextBlock(prompt)),
	}
	resp, err := t.client.Beta.Messages.New(ctx, params)
	if resp != nil {
		if rerr := refusal(resp); rerr != nil {
			return nil, rerr
		}
	}
	if err != nil {
		if errors.Is(err, anthropic.ErrStructuredOutputParse) {
			return nil, fmt.Errorf("could not parse plan (stop_reason: %s): %w", resp.StopReason, err)
		}
		return nil, err
	}
	return out, nil
}

func (t *Trainer) WorkoutPlan(ctx context.Context, personaID string, p Profile, feedback string) (*WorkoutPlan, error) {
	prompt := joinNonEmpty(
		"Design a weekly gym workout plan for this person.",
		describeProfile(p),
		fmt.Sprintf("Rules: create exactly %d sessions on different days. Use their preferred days when given, and spread sessions so muscle groups get rest. Match their experience, equipment, session length and any limitations. Use dayOfWeek 0 = Sunday ... 6 = Saturday.", p.DaysPerWeek),
		ifSet(feedback, "The user asked for these changes to their previous plan: "+feedback),
	)
	return generate[WorkoutPlan](ctx, t, personaID, prompt)
}

func (t *Trainer) MealPlan(ctx context.Context, personaID string, p Profile, feedback string) (*MealPlan, error) {
	prompt := joinNonEmpty(
		"Create a 7-day meal plan that supports this person's training goal.",
		describeProfile(p),
		"Rules: estimate a sensible daily calorie and macro target, respect their diet and allergies strictly, use simple affordable foods, and include a consolidated grocery list. Use dayOfWeek 0 = Sunday ... 6 = Saturday and cover all 7 days.",
		ifSet(feedback, "The user asked for these changes to their previous meal plan: "+feedback),
	)
	return generate[MealPlan](ctx, t, personaID, prompt)
}

func (t *Trainer) Nudges(ctx context.Context, personaID string, p Profile) (*Nudges, error) {
	prompt := joinNonEmpty(
		"Write push notification lines in your own voice for this person. They rotate randomly, so make each one distinct.",
		describeProfile(p),
		"Write 10 reminders (sent shortly before a scheduled gym session), 6 missedWorkout lines (sent when location shows they never reached the gym that day) and 6 checkedIn lines (sent when they arrive at the gym). Address them by first name sometimes. Each under 110 characters.",
	)
	return generate[Nudges](ctx, t, personaID, prompt)
}

// Chat returns the trainer's reply to the conversation in history, whose last
// message is the user's newest one.
func (t *Trainer) Chat(ctx context.Context, personaID string, p Profile, appContext string, history []ChatMessage) (string, error) {
	system := joinNonEmpty(
		systemPrompt(personaID),
		"You are chatting with your client in the app. Keep replies short and conversational (usually 1-4 short paragraphs or a brief list) since they read on a phone. Use their plan and attendance below when relevant.",
		"About your client:\n"+describeProfile(p),
		ifSet(appContext, "Current app data:\n"+appContext),
	)
	params := baseParams(system, anthropic.BetaOutputConfigEffortLow)
	// Cache the system prompt and history so each new turn only pays for the new message.
	params.CacheControl = anthropic.NewBetaCacheControlEphemeralParam()
	for _, m := range history {
		block := anthropic.NewBetaTextBlock(m.Content)
		if m.Role == "assistant" {
			params.Messages = append(params.Messages, anthropic.BetaMessageParam{
				OfAssistant: &anthropic.BetaAssistantMessageParam{
					Content: []anthropic.BetaContentBlockParamUnion{block},
				},
			})
		} else {
			params.Messages = append(params.Messages, anthropic.NewBetaUserMessage(block))
		}
	}
	resp, err := t.client.Beta.Messages.New(ctx, params)
	if err != nil {
		return "", err
	}
	if rerr := refusal(resp); rerr != nil {
		return "", rerr
	}
	var parts []string
	for _, block := range resp.Content {
		if block.Type == "text" {
			parts = append(parts, block.Text)
		}
	}
	return strings.TrimSpace(strings.Join(parts, "\n")), nil
}

func ifSet(cond, s string) string {
	if cond == "" {
		return ""
	}
	return s
}
