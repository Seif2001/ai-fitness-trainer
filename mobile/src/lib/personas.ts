// Keep ids in sync with backend/internal/trainer/personas.go.
export type PersonaCard = {
  id: string;
  name: string;
  tagline: string;
  emoji: string;
  color: string;
  intro: string;
};

export const PERSONAS: PersonaCard[] = [
  {
    id: "maya",
    name: "Coach Maya",
    tagline: "Upbeat hype coach",
    emoji: "🔥",
    color: "#FF6B35",
    intro: "Hey! I'm Maya. We're going to make the gym the best part of your day.",
  },
  {
    id: "rex",
    name: "Sergeant Rex",
    tagline: "Tough-love drill instructor",
    emoji: "🪖",
    color: "#4A5D23",
    intro: "Rex here. You set the goal, I make sure you show up. No excuses.",
  },
  {
    id: "leo",
    name: "Leo",
    tagline: "Calm, mindful mobility coach",
    emoji: "🌿",
    color: "#2A9D8F",
    intro: "Hi, I'm Leo. Steady, consistent progress. We'll build habits that last.",
  },
  {
    id: "nadia",
    name: "Dr. Nadia",
    tagline: "Evidence-based strength scientist",
    emoji: "🧪",
    color: "#5E60CE",
    intro: "I'm Nadia. Every set in your plan will have a reason behind it.",
  },
];

export function personaById(id: string | null | undefined): PersonaCard {
  return PERSONAS.find((p) => p.id === id) ?? PERSONAS[0];
}
