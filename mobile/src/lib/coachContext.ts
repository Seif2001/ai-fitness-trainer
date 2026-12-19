import { DAY_NAMES, currentWeek, dateKey } from "./dates";
import type { AppData } from "./types";

/** Sessions completed in a row, counting back from the most recent planned day. */
export function streak(data: AppData): number {
  const planned = new Set(data.workoutPlan?.sessions.map((s) => s.dayOfWeek) ?? []);
  if (planned.size === 0) return 0;
  let count = 0;
  const d = new Date();
  // Today doesn't break the streak until it's over.
  if (planned.has(d.getDay()) && !data.attendance[dateKey(d)]) d.setDate(d.getDate() - 1);
  for (let i = 0; i < 120; i++) {
    if (planned.has(d.getDay())) {
      if (!data.attendance[dateKey(d)]) break;
      count++;
    }
    d.setDate(d.getDate() - 1);
  }
  return count;
}

/** A compact summary of app state that the trainer sees with every chat message. */
export function buildCoachContext(data: AppData): string {
  const now = new Date();
  const plan = data.workoutPlan;
  const today = plan?.sessions.find((s) => s.dayOfWeek === now.getDay());
  const lines = [
    `Now: ${DAY_NAMES[now.getDay()]} ${dateKey(now)} ${now.toTimeString().slice(0, 5)}`,
    plan &&
      `Weekly plan "${plan.title}": ${plan.sessions
        .map((s) => `${DAY_NAMES[s.dayOfWeek]} - ${s.focus}`)
        .join("; ")}`,
    today
      ? `Today's session: ${today.focus} (${today.exercises.map((e) => `${e.name} ${e.sets}x${e.reps}`).join(", ")})`
      : "Today is a rest day.",
    `Checked in at the gym today: ${data.attendance[dateKey(now)] ? "yes" : "no"}`,
  ];

  if (plan) {
    const week = currentWeek(now).filter((d) => plan.sessions.some((s) => s.dayOfWeek === d.getDay()));
    const done = week.filter((d) => data.attendance[dateKey(d)]).length;
    const missed = week.filter((d) => d < new Date(now.toDateString()) && !data.attendance[dateKey(d)]);
    lines.push(`This week: ${done} of ${week.length} gym sessions done.`);
    if (missed.length) lines.push(`Missed this week: ${missed.map((d) => DAY_NAMES[d.getDay()]).join(", ")}`);
    lines.push(`Current streak: ${streak(data)} sessions.`);
  }
  if (!data.gym) lines.push("The user has not set their gym location yet, so check-ins aren't verified.");
  if (data.mealPlan) {
    lines.push(
      `Nutrition target: ${data.mealPlan.dailyCalories} kcal, ${data.mealPlan.proteinG} g protein, ${data.mealPlan.carbsG} g carbs, ${data.mealPlan.fatG} g fat.`,
    );
  }
  return lines.filter(Boolean).join("\n");
}
