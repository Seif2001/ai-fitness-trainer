import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { dateKey, parseTime, pick } from "./dates";
import { personaById } from "./personas";
import type { AppData } from "./types";

const CHANNEL_ID = "gym";
const DAYS_AHEAD = 14; // iOS keeps at most 64 pending notifications; we use up to 28.
const REMINDER_MINUTES_BEFORE = 60;
const MISSED_GRACE_MINUTES = 90; // after the planned session should have ended

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export async function ensureNotificationPermission(): Promise<boolean> {
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: "Gym reminders",
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
  if (!Device.isDevice) return false;
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const asked = await Notifications.requestPermissionsAsync();
  return asked.granted;
}

function sessionStart(data: AppData, day: Date): Date {
  const { hour, minute } = parseTime(data.profile?.preferredTime ?? "18:00");
  const d = new Date(day);
  d.setHours(hour, minute, 0, 0);
  return d;
}

function missedTime(data: AppData, day: Date): Date {
  const minutes = (data.profile?.sessionMinutes ?? 60) + MISSED_GRACE_MINUTES;
  return new Date(sessionStart(data, day).getTime() + minutes * 60_000);
}

function sessionFor(data: AppData, day: Date) {
  return data.workoutPlan?.sessions.find((s) => s.dayOfWeek === day.getDay());
}

async function scheduleAt(identifier: string, date: Date, title: string, body: string) {
  if (date.getTime() <= Date.now()) return;
  await Notifications.scheduleNotificationAsync({
    identifier,
    content: { title, body, data: { kind: identifier.split("-")[0] } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date, channelId: CHANNEL_ID },
  });
}

/** "You never made it to the gym" check for one day. Only makes sense once a gym location is set. */
export async function scheduleMissedCheck(data: AppData, day: Date): Promise<void> {
  const session = sessionFor(data, day);
  if (!session || !data.gym || data.attendance[dateKey(day)]) return;
  const persona = personaById(data.personaId);
  await scheduleAt(
    `missed-${dateKey(day)}`,
    missedTime(data, day),
    `${persona.emoji} ${persona.name}`,
    pick(data.nudges?.missedWorkout, `No gym check-in today. ${session.focus} is still waiting for you.`),
  );
}

/**
 * Rebuilds every scheduled gym notification for the next two weeks.
 * Call on app start, after plans change, and after a check-in.
 */
export async function rescheduleGymNotifications(data: AppData): Promise<void> {
  await Notifications.cancelAllScheduledNotificationsAsync();
  if (!data.workoutPlan || !data.profile) return;
  const persona = personaById(data.personaId);

  for (let i = 0; i < DAYS_AHEAD; i++) {
    const day = new Date();
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() + i);
    const session = sessionFor(data, day);
    if (!session || data.attendance[dateKey(day)]) continue;

    const start = sessionStart(data, day);
    const reminderAt = new Date(start.getTime() - REMINDER_MINUTES_BEFORE * 60_000);
    await scheduleAt(
      `reminder-${dateKey(day)}`,
      reminderAt,
      `${persona.emoji} ${session.focus} at ${data.profile.preferredTime}`,
      pick(data.nudges?.reminders, `Gym day! ${session.focus}, about ${session.durationMinutes} min. Let's go.`),
    );
    await scheduleMissedCheck(data, day);
  }
}

export async function cancelMissedCheck(key: string): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(`missed-${key}`).catch(() => {});
}

export async function notifyNow(title: string, body: string): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    content: { title, body },
    trigger: null,
  });
}
