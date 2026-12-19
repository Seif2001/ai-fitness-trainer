import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Attendance, Gym, MealPlan, Nudges, Profile, WorkoutPlan } from "./types";

// Set EXPO_PUBLIC_API_URL in mobile/.env, e.g. http://192.168.1.20:8787 (your computer's LAN IP).
const API_URL = process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:8787";
const APP_SECRET = process.env.EXPO_PUBLIC_APP_SECRET;
const TOKEN_KEY = "ai-trainer/token/v1";

let tokenPromise: Promise<string> | null = null;

/** The device account's bearer token, creating the account on first use. */
function deviceToken(): Promise<string> {
  tokenPromise ??= (async () => {
    const saved = await AsyncStorage.getItem(TOKEN_KEY);
    if (saved) return saved;
    const { token } = await request<{ token: string }>("POST", "/v1/auth/device", undefined, false);
    await AsyncStorage.setItem(TOKEN_KEY, token);
    return token;
  })().catch((err) => {
    tokenPromise = null;
    throw err;
  });
  return tokenPromise;
}

async function forgetToken() {
  tokenPromise = null;
  await AsyncStorage.removeItem(TOKEN_KEY);
}

async function request<T>(method: string, path: string, body?: unknown, auth = true, retried = false): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (APP_SECRET) headers["x-app-secret"] = APP_SECRET;
  if (auth) headers.Authorization = `Bearer ${await deviceToken()}`;
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  // The server forgot this device (for example a wiped database): make a new account once.
  if (res.status === 401 && auth && !retried) {
    await forgetToken();
    return request<T>(method, path, body, auth, true);
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  }
  return data as T;
}

type GymBody = { name: string; latitude: number; longitude: number; radius: number };

export const api = {
  // The trainer calls also save the current persona and profile on the server.
  chat: (personaId: string, profile: Profile, context: string, message: string) =>
    request<{ reply: string }>("POST", "/v1/chat", { personaId, profile, context, message }),
  clearChat: () => request<void>("DELETE", "/v1/chat"),
  workoutPlan: (personaId: string, profile: Profile, feedback = "") =>
    request<WorkoutPlan>("POST", "/v1/workout-plan", { personaId, profile, feedback }),
  mealPlan: (personaId: string, profile: Profile, feedback = "") =>
    request<MealPlan>("POST", "/v1/meal-plan", { personaId, profile, feedback }),
  nudges: (personaId: string, profile: Profile) =>
    request<Nudges>("POST", "/v1/nudges", { personaId, profile }),

  saveMe: (personaId: string | null, profile: Profile | null) =>
    request<unknown>("PUT", "/v1/me", {
      ...(personaId ? { personaId } : {}),
      ...(profile ? { profile } : {}),
    }),
  saveGym: (gym: Gym | null) =>
    gym
      ? request<GymBody>("PUT", "/v1/me/gym", {
          name: gym.name,
          latitude: gym.latitude,
          longitude: gym.longitude,
          radius: gym.radius,
        })
      : request<void>("DELETE", "/v1/me/gym"),
  /** Sends check-ins; days the server already has are ignored, so resending is safe. */
  checkIns: (items: { day: string; at: string; latitude?: number; longitude?: number }[]) =>
    items.length
      ? request<{ added: number }>("POST", "/v1/check-ins", { checkIns: items.slice(-1000) })
      : Promise.resolve({ added: 0 }),
  /** Deletes the account and everything stored for it, then forgets the token. */
  deleteAccount: async () => {
    if (!(await AsyncStorage.getItem(TOKEN_KEY))) return;
    await request<void>("DELETE", "/v1/me");
    await forgetToken();
  },
};

export function attendanceToCheckIns(attendance: Attendance) {
  return Object.entries(attendance)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, at]) => ({ day, at }));
}
