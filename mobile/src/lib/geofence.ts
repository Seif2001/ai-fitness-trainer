import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { api } from "./api";
import { dateKey, distanceMeters, pick } from "./dates";
import { cancelMissedCheck, notifyNow, rescheduleGymNotifications, scheduleMissedCheck } from "./notifications";
import { personaById } from "./personas";
import { loadData, recordCheckIn } from "./storage";
import type { AppData, Gym } from "./types";

export const GEOFENCE_TASK = "gym-geofence";
/** A visit only counts as a workout once you've been at the gym this long. */
export const MIN_VISIT_MINUTES = 20;

const VISIT_KEY = "ai-trainer/visit/v1"; // ISO time you entered the gym

async function completeCheckIn(at: Date): Promise<AppData | null> {
  const { data, isNew } = await recordCheckIn(dateKey(at), at);
  await AsyncStorage.removeItem(VISIT_KEY);
  if (!isNew) return null;
  await rescheduleGymNotifications(data);
  return data;
}

async function onEnter() {
  const now = new Date();
  await AsyncStorage.setItem(VISIT_KEY, now.toISOString());
  // You're here, so hold off the "you missed the gym" notification.
  await cancelMissedCheck(dateKey(now));
  const data = await loadData();
  const persona = personaById(data.personaId);
  await notifyNow(
    `${persona.emoji} ${persona.name}`,
    pick(data.nudges?.checkedIn, "You made it to the gym! Get after it."),
  );
}

async function onExit() {
  const enteredIso = await AsyncStorage.getItem(VISIT_KEY);
  if (!enteredIso) return;
  const entered = new Date(enteredIso);
  const minutes = (Date.now() - entered.getTime()) / 60_000;
  if (minutes >= MIN_VISIT_MINUTES) {
    await completeCheckIn(entered);
    return;
  }
  // Too short to be a workout: put the missed-workout check back for today.
  await AsyncStorage.removeItem(VISIT_KEY);
  await scheduleMissedCheck(await loadData(), new Date());
}

/**
 * Counts an ongoing gym visit once it has lasted long enough, even before you leave.
 * Called when the app comes to the foreground.
 */
export async function settlePendingVisit(): Promise<AppData | null> {
  const enteredIso = await AsyncStorage.getItem(VISIT_KEY);
  if (!enteredIso) return null;
  const entered = new Date(enteredIso);
  if (dateKey(entered) !== dateKey()) {
    await AsyncStorage.removeItem(VISIT_KEY);
    return null;
  }
  if ((Date.now() - entered.getTime()) / 60_000 < MIN_VISIT_MINUTES) return null;
  return completeCheckIn(entered);
}

type GeofenceEvent = { eventType: Location.GeofencingEventType; region: Location.LocationRegion };

// Must be defined at module scope so it is registered when the app starts in the background.
TaskManager.defineTask<GeofenceEvent>(GEOFENCE_TASK, async ({ data, error }) => {
  if (error || !data) return;
  if (data.eventType === Location.GeofencingEventType.Enter) await onEnter();
  if (data.eventType === Location.GeofencingEventType.Exit) await onExit();
});

export type GeofenceStatus = "active" | "foreground-only" | "denied";

/** Starts watching the gym location in the background. Needs "Always" location permission. */
export async function startGymGeofence(gym: Gym): Promise<GeofenceStatus> {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (!fg.granted) return "denied";
  try {
    const bg = await Location.requestBackgroundPermissionsAsync();
    if (!bg.granted) return "foreground-only";
    await Location.startGeofencingAsync(GEOFENCE_TASK, [
      {
        identifier: "gym",
        latitude: gym.latitude,
        longitude: gym.longitude,
        radius: gym.radius,
        notifyOnEnter: true,
        notifyOnExit: true,
      },
    ]);
    return "active";
  } catch (err) {
    // Expo Go can't run background location; a development build can.
    console.warn("Background geofencing unavailable:", err);
    return "foreground-only";
  }
}

export async function stopGymGeofence(): Promise<void> {
  if (await Location.hasStartedGeofencingAsync(GEOFENCE_TASK).catch(() => false)) {
    await Location.stopGeofencingAsync(GEOFENCE_TASK);
  }
}

export async function currentCoords() {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (!fg.granted) throw new Error("Location permission is needed for this.");
  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
  return pos.coords;
}

/** Manual check-in: confirms with GPS that you are at your gym right now. */
export async function checkInNow(gym: Gym): Promise<{ ok: boolean; distance: number; data?: AppData }> {
  const coords = await currentCoords();
  const distance = distanceMeters(coords, gym);
  const tolerance = gym.radius + Math.min(coords.accuracy ?? 0, 100);
  if (distance > tolerance) return { ok: false, distance };
  const now = new Date();
  const { data } = await recordCheckIn(dateKey(now), now);
  await AsyncStorage.removeItem(VISIT_KEY);
  // Send the position too, so the server can verify the visit against the saved gym.
  await api
    .checkIns([{ day: dateKey(now), at: now.toISOString(), latitude: coords.latitude, longitude: coords.longitude }])
    .catch(() => {});
  await rescheduleGymNotifications(data);
  return { ok: true, distance, data };
}
