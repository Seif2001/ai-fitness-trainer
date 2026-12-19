import { z } from "zod";

// ---- Request payloads from the app ----

export const ProfileSchema = z.object({
  name: z.string().max(60).default(""),
  age: z.number().int().optional(),
  sex: z.string().max(20).optional(),
  heightCm: z.number().optional(),
  weightKg: z.number().optional(),
  goal: z.string().max(80), // e.g. "Lose fat", "Build muscle"
  experience: z.string().max(40), // beginner | intermediate | advanced
  daysPerWeek: z.number().int().min(1).max(7),
  preferredDays: z.array(z.number().int().min(0).max(6)).max(7), // 0 = Sunday
  preferredTime: z.string().max(5), // "HH:MM"
  sessionMinutes: z.number().int().min(10).max(180),
  equipment: z.string().max(80),
  injuries: z.string().max(300).default(""),
  diet: z.string().max(80).default("No preference"),
  allergies: z.string().max(200).default(""),
  notes: z.string().max(500).default(""),
});
export type Profile = z.infer<typeof ProfileSchema>;

export const ChatRequestSchema = z.object({
  personaId: z.string(),
  profile: ProfileSchema,
  // Short app-provided context: plan summary, attendance stats, today's date.
  context: z.string().max(4000).default(""),
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().min(1).max(4000),
      }),
    )
    .min(1)
    .max(60),
});

export const PlanRequestSchema = z.object({
  personaId: z.string(),
  profile: ProfileSchema,
  feedback: z.string().max(1000).default(""), // optional "make it harder", etc.
});

// ---- Structured outputs from Claude ----

export const WorkoutPlanSchema = z.object({
  title: z.string(),
  summary: z.string(),
  sessions: z.array(
    z.object({
      dayOfWeek: z.number().int().describe("0 = Sunday ... 6 = Saturday"),
      focus: z.string(),
      durationMinutes: z.number().int(),
      warmup: z.string(),
      exercises: z.array(
        z.object({
          name: z.string(),
          sets: z.number().int(),
          reps: z.string().describe('e.g. "8-10", "30s", "AMRAP"'),
          restSeconds: z.number().int(),
          notes: z.string(),
        }),
      ),
      cooldown: z.string(),
    }),
  ),
  progression: z.string(),
  restDayAdvice: z.string(),
});
export type WorkoutPlan = z.infer<typeof WorkoutPlanSchema>;

export const MealPlanSchema = z.object({
  dailyCalories: z.number().int(),
  proteinG: z.number().int(),
  carbsG: z.number().int(),
  fatG: z.number().int(),
  rationale: z.string(),
  days: z.array(
    z.object({
      dayOfWeek: z.number().int().describe("0 = Sunday ... 6 = Saturday"),
      meals: z.array(
        z.object({
          slot: z.string().describe("Breakfast, Lunch, Dinner, Snack, Pre-workout..."),
          name: z.string(),
          description: z.string(),
          calories: z.number().int(),
          proteinG: z.number().int(),
        }),
      ),
    }),
  ),
  groceryList: z.array(z.string()),
  tips: z.array(z.string()),
});
export type MealPlan = z.infer<typeof MealPlanSchema>;

export const NudgesSchema = z.object({
  reminders: z.array(z.string()).describe("Pre-workout push notifications, under 110 characters each"),
  missedWorkout: z.array(z.string()).describe("Sent when the user did not show up at the gym, under 110 characters each"),
  checkedIn: z.array(z.string()).describe("Sent when the user arrives at the gym, under 110 characters each"),
});
export type Nudges = z.infer<typeof NudgesSchema>;
