package trainer

import (
	"errors"
	"fmt"
	"regexp"
	"strings"
)

// Profile is what the user tells us about themselves during onboarding.
// JSON field names match the Expo app (mobile/src/lib/types.ts).
type Profile struct {
	Name           string   `json:"name"`
	Age            *int     `json:"age,omitempty"`
	Sex            string   `json:"sex,omitempty"`
	HeightCm       *float64 `json:"heightCm,omitempty"`
	WeightKg       *float64 `json:"weightKg,omitempty"`
	Goal           string   `json:"goal"`
	Experience     string   `json:"experience"`
	DaysPerWeek    int      `json:"daysPerWeek"`
	PreferredDays  []int    `json:"preferredDays"` // 0 = Sunday
	PreferredTime  string   `json:"preferredTime"` // "HH:MM", 24h
	SessionMinutes int      `json:"sessionMinutes"`
	Equipment      string   `json:"equipment"`
	Injuries       string   `json:"injuries"`
	Diet           string   `json:"diet"`
	Allergies      string   `json:"allergies"`
	Notes          string   `json:"notes"`
}

var hhmm = regexp.MustCompile(`^([01]\d|2[0-3]):[0-5]\d$`)

// Validate checks the same limits the old Node server enforced.
func (p *Profile) Validate() error {
	var errs []string
	check := func(ok bool, msg string) {
		if !ok {
			errs = append(errs, msg)
		}
	}
	p.Diet = strings.TrimSpace(p.Diet)
	if p.Diet == "" {
		p.Diet = "No preference"
	}
	check(len(p.Name) <= 60, "name: at most 60 characters")
	check(p.Age == nil || (*p.Age >= 10 && *p.Age <= 100), "age: between 10 and 100")
	check(len(p.Sex) <= 20, "sex: at most 20 characters")
	check(p.HeightCm == nil || (*p.HeightCm >= 100 && *p.HeightCm <= 250), "heightCm: between 100 and 250")
	check(p.WeightKg == nil || (*p.WeightKg >= 30 && *p.WeightKg <= 300), "weightKg: between 30 and 300")
	check(p.Goal != "" && len(p.Goal) <= 80, "goal: required, at most 80 characters")
	check(p.Experience != "" && len(p.Experience) <= 40, "experience: required, at most 40 characters")
	check(p.DaysPerWeek >= 1 && p.DaysPerWeek <= 7, "daysPerWeek: between 1 and 7")
	check(len(p.PreferredDays) <= 7, "preferredDays: at most 7")
	for _, d := range p.PreferredDays {
		check(d >= 0 && d <= 6, "preferredDays: each between 0 (Sunday) and 6")
	}
	check(hhmm.MatchString(p.PreferredTime), "preferredTime: HH:MM")
	check(p.SessionMinutes >= 10 && p.SessionMinutes <= 180, "sessionMinutes: between 10 and 180")
	check(p.Equipment != "" && len(p.Equipment) <= 80, "equipment: required, at most 80 characters")
	check(len(p.Injuries) <= 300, "injuries: at most 300 characters")
	check(len(p.Diet) <= 80, "diet: at most 80 characters")
	check(len(p.Allergies) <= 200, "allergies: at most 200 characters")
	check(len(p.Notes) <= 500, "notes: at most 500 characters")
	if len(errs) > 0 {
		return fmt.Errorf("invalid profile: %s", strings.Join(errs, "; "))
	}
	return nil
}

// ---- Structured outputs from Claude. The jsonschema tags become the schema
// Claude must follow; fields without omitempty are required.

type Exercise struct {
	Name        string `json:"name"`
	Sets        int    `json:"sets"`
	Reps        string `json:"reps" jsonschema:"description=e.g. 8-10 or 30s or AMRAP"`
	RestSeconds int    `json:"restSeconds"`
	Notes       string `json:"notes"`
}

type WorkoutSession struct {
	DayOfWeek       int        `json:"dayOfWeek" jsonschema:"description=0 = Sunday ... 6 = Saturday"`
	Focus           string     `json:"focus"`
	DurationMinutes int        `json:"durationMinutes"`
	Warmup          string     `json:"warmup"`
	Exercises       []Exercise `json:"exercises"`
	Cooldown        string     `json:"cooldown"`
}

type WorkoutPlan struct {
	Title         string           `json:"title"`
	Summary       string           `json:"summary"`
	Sessions      []WorkoutSession `json:"sessions"`
	Progression   string           `json:"progression"`
	RestDayAdvice string           `json:"restDayAdvice"`
}

type Meal struct {
	Slot        string `json:"slot" jsonschema:"description=Breakfast, Lunch, Dinner, Snack, Pre-workout..."`
	Name        string `json:"name"`
	Description string `json:"description"`
	Calories    int    `json:"calories"`
	ProteinG    int    `json:"proteinG"`
}

type MealDay struct {
	DayOfWeek int    `json:"dayOfWeek" jsonschema:"description=0 = Sunday ... 6 = Saturday"`
	Meals     []Meal `json:"meals"`
}

type MealPlan struct {
	DailyCalories int       `json:"dailyCalories"`
	ProteinG      int       `json:"proteinG"`
	CarbsG        int       `json:"carbsG"`
	FatG          int       `json:"fatG"`
	Rationale     string    `json:"rationale"`
	Days          []MealDay `json:"days"`
	GroceryList   []string  `json:"groceryList"`
	Tips          []string  `json:"tips"`
}

type Nudges struct {
	Reminders     []string `json:"reminders" jsonschema:"description=Pre-workout push notifications, under 110 characters each"`
	MissedWorkout []string `json:"missedWorkout" jsonschema:"description=Sent when the user did not show up at the gym, under 110 characters each"`
	CheckedIn     []string `json:"checkedIn" jsonschema:"description=Sent when the user arrives at the gym, under 110 characters each"`
}

// ChatMessage is one turn of the coach chat.
type ChatMessage struct {
	Role    string `json:"role"` // "user" or "assistant"
	Content string `json:"content"`
}

// ErrRefused means Claude declined the request on safety grounds.
var ErrRefused = errors.New("trainer declined the request")
