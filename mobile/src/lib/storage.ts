import AsyncStorage from "@react-native-async-storage/async-storage";
import type { AppData, Attendance } from "./types";

const KEY = "ai-trainer/data/v1";

export const EMPTY_DATA: AppData = {
  personaId: null,
  profile: null,
  workoutPlan: null,
  mealPlan: null,
  nudges: null,
  gym: null,
  attendance: {},
  chat: [],
};

export async function loadData(): Promise<AppData> {
  const raw = await AsyncStorage.getItem(KEY);
  if (!raw) return EMPTY_DATA;
  try {
    return { ...EMPTY_DATA, ...(JSON.parse(raw) as Partial<AppData>) };
  } catch {
    return EMPTY_DATA;
  }
}

export async function saveData(data: AppData): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(data));
}

/** Used by the background geofence task, which runs outside React. */
export async function recordCheckIn(dateKey: string, at: Date): Promise<{ data: AppData; isNew: boolean }> {
  const data = await loadData();
  if (data.attendance[dateKey]) return { data, isNew: false };
  const attendance: Attendance = { ...data.attendance, [dateKey]: at.toISOString() };
  const next = { ...data, attendance };
  await saveData(next);
  return { data: next, isNew: true };
}
