// Shapes shared with the backend (backend/internal/trainer/types.go).

export type Profile = {
  name: string;
  age?: number;
  sex?: string;
  heightCm?: number;
  weightKg?: number;
  goal: string;
  experience: string;
  daysPerWeek: number;
  preferredDays: number[]; // 0 = Sunday
  preferredTime: string; // "HH:MM", 24h
  sessionMinutes: number;
  equipment: string;
  injuries: string;
  diet: string;
  allergies: string;
  notes: string;
};

export type Exercise = {
  name: string;
  sets: number;
  reps: string;
  restSeconds: number;
  notes: string;
};

export type WorkoutSession = {
  dayOfWeek: number;
  focus: string;
  durationMinutes: number;
  warmup: string;
  exercises: Exercise[];
  cooldown: string;
};

export type WorkoutPlan = {
  title: string;
  summary: string;
  sessions: WorkoutSession[];
  progression: string;
  restDayAdvice: string;
};

export type Meal = {
  slot: string;
  name: string;
  description: string;
  calories: number;
  proteinG: number;
};

export type MealPlan = {
  dailyCalories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  rationale: string;
  days: { dayOfWeek: number; meals: Meal[] }[];
  groceryList: string[];
  tips: string[];
};

export type Nudges = {
  reminders: string[];
  missedWorkout: string[];
  checkedIn: string[];
};

export type Gym = {
  name: string;
  latitude: number;
  longitude: number;
  radius: number; // meters
};

export type ChatMessage = { role: "user" | "assistant"; content: string };

// date "YYYY-MM-DD" (local) -> ISO timestamp of check-in
export type Attendance = Record<string, string>;

export type AppData = {
  personaId: string | null;
  profile: Profile | null;
  workoutPlan: WorkoutPlan | null;
  mealPlan: MealPlan | null;
  nudges: Nudges | null;
  gym: Gym | null;
  attendance: Attendance;
  chat: ChatMessage[];
};
