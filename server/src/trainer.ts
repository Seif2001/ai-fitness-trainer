import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { getPersona } from "./personas.js";
import {
  MealPlanSchema,
  NudgesSchema,
  WorkoutPlanSchema,
  type Profile,
} from "./schemas.js";

// Reads ANTHROPIC_API_KEY (or an `ant auth login` profile) from the environment.
const client = new Anthropic();

const MODEL = "claude-opus-5-5";
// On a safety decline, the API re-runs the request on Anthropic's recommended fallback model.
const FALLBACK = {
  betas: ["server-side-fallback-2026-07-01"] as Anthropic.Beta.AnthropicBeta[],
  fallbacks: "default" as const,
};

export class TrainerRefusalError extends Error {}

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function describeProfile(p: Profile): string {
  const lines = [
    p.name && `Name: ${p.name}`,
    p.age && `Age: ${p.age}`,
    p.sex && `Sex: ${p.sex}`,
    p.heightCm && `Height: ${p.heightCm} cm`,
    p.weightKg && `Weight: ${p.weightKg} kg`,
    `Goal: ${p.goal}`,
    `Experience: ${p.experience}`,
    `Wants to train ${p.daysPerWeek} days/week, about ${p.sessionMinutes} min per session, around ${p.preferredTime}`,
    p.preferredDays.length > 0 &&
      `Preferred days: ${p.preferredDays.map((d) => DAY_NAMES[d]).join(", ")}`,
    `Equipment: ${p.equipment}`,
    p.injuries && `Injuries / limitations: ${p.injuries}`,
    `Diet: ${p.diet}`,
    p.allergies && `Allergies: ${p.allergies}`,
    p.notes && `Other notes: ${p.notes}`,
  ];
  return lines.filter(Boolean).join("\n");
}

function systemPrompt(personaId: string): string {
  const persona = getPersona(personaId);
  return [
    `You are ${persona.name}, a personal fitness trainer inside a mobile fitness app. ${persona.voice}`,
    "Stay in character, but always give safe, sound training and nutrition guidance.",
    "You are not a doctor or dietitian: for pain, injuries, medical conditions, pregnancy or disordered eating, encourage the user to see a qualified professional, and never recommend extreme calorie deficits or unsafe supplements.",
  ].join("\n\n");
}

async function generate<T extends z.ZodType>(
  personaId: string,
  schema: T,
  prompt: string,
): Promise<z.infer<T>> {
  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    ...FALLBACK,
    output_config: { effort: "medium", format: betaZodOutputFormat(schema) },
    system: systemPrompt(personaId),
    messages: [{ role: "user", content: prompt }],
  });
  if (response.stop_reason === "refusal") {
    throw new TrainerRefusalError(response.stop_details?.explanation ?? "Request declined");
  }
  if (!response.parsed_output) {
    throw new Error(`Could not parse plan (stop_reason: ${response.stop_reason})`);
  }
  return response.parsed_output as z.infer<T>;
}

export function generateWorkoutPlan(personaId: string, profile: Profile, feedback: string) {
  return generate(
    personaId,
    WorkoutPlanSchema,
    [
      "Design a weekly gym workout plan for this person.",
      describeProfile(profile),
      `Rules: create exactly ${profile.daysPerWeek} sessions on different days. Use their preferred days when given, and spread sessions so muscle groups get rest. Match their experience, equipment, session length and any limitations. Use dayOfWeek 0 = Sunday ... 6 = Saturday.`,
      feedback && `The user asked for these changes to their previous plan: ${feedback}`,
    ]
      .filter(Boolean)
      .join("\n\n"),
  );
}

export function generateMealPlan(personaId: string, profile: Profile, feedback: string) {
  return generate(
    personaId,
    MealPlanSchema,
    [
      "Create a 7-day meal plan that supports this person's training goal.",
      describeProfile(profile),
      "Rules: estimate a sensible daily calorie and macro target, respect their diet and allergies strictly, use simple affordable foods, and include a consolidated grocery list. Use dayOfWeek 0 = Sunday ... 6 = Saturday and cover all 7 days.",
      feedback && `The user asked for these changes to their previous meal plan: ${feedback}`,
    ]
      .filter(Boolean)
      .join("\n\n"),
  );
}

export function generateNudges(personaId: string, profile: Profile) {
  return generate(
    personaId,
    NudgesSchema,
    [
      "Write push notification lines in your own voice for this person. They rotate randomly, so make each one distinct.",
      describeProfile(profile),
      "Write 10 reminders (sent shortly before a scheduled gym session), 6 missedWorkout lines (sent when location shows they never reached the gym that day) and 6 checkedIn lines (sent when they arrive at the gym). Address them by first name sometimes. Each under 110 characters.",
    ].join("\n\n"),
  );
}

export async function chat(
  personaId: string,
  profile: Profile,
  context: string,
  messages: Anthropic.Beta.BetaMessageParam[],
): Promise<string> {
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    ...FALLBACK,
    output_config: { effort: "low" },
    cache_control: { type: "ephemeral" },
    system: [
      systemPrompt(personaId),
      "You are chatting with your client in the app. Keep replies short and conversational (usually 1-4 short paragraphs or a brief list) since they read on a phone. Use their plan and attendance below when relevant.",
      `About your client:\n${describeProfile(profile)}`,
      context && `Current app data:\n${context}`,
    ]
      .filter(Boolean)
      .join("\n\n"),
    messages,
  });
  if (response.stop_reason === "refusal") {
    throw new TrainerRefusalError(response.stop_details?.explanation ?? "Request declined");
  }
  return response.content
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("\n")
    .trim();
}
