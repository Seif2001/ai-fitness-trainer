import type { ChatMessage, MealPlan, Nudges, Profile, WorkoutPlan } from "./types";

// Set EXPO_PUBLIC_API_URL in mobile/.env, e.g. http://192.168.1.20:8787 (your computer's LAN IP).
const API_URL = process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:8787";
const APP_SECRET = process.env.EXPO_PUBLIC_APP_SECRET;

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(APP_SECRET ? { "x-app-secret": APP_SECRET } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  chat: (personaId: string, profile: Profile, context: string, messages: ChatMessage[]) =>
    post<{ reply: string }>("/api/chat", { personaId, profile, context, messages }),
  workoutPlan: (personaId: string, profile: Profile, feedback = "") =>
    post<WorkoutPlan>("/api/workout-plan", { personaId, profile, feedback }),
  mealPlan: (personaId: string, profile: Profile, feedback = "") =>
    post<MealPlan>("/api/meal-plan", { personaId, profile, feedback }),
  nudges: (personaId: string, profile: Profile) =>
    post<Nudges>("/api/nudges", { personaId, profile }),
};
