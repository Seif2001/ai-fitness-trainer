import { router } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, ScrollView, Switch, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Body, Button, Card, Chips, Field, Label, Title, colors } from "../components/ui";
import { api } from "../lib/api";
import { DAY_SHORT } from "../lib/dates";
import { ensureNotificationPermission, rescheduleGymNotifications } from "../lib/notifications";
import { PERSONAS, personaById } from "../lib/personas";
import { useApp } from "../lib/store";
import type { Profile } from "../lib/types";

const GOALS = ["Lose fat", "Build muscle", "Get stronger", "General fitness", "Endurance"] as const;
const LEVELS = ["Beginner", "Intermediate", "Advanced"] as const;
const EQUIPMENT = ["Full gym", "Dumbbells only", "Bodyweight"] as const;
const DIETS = ["No preference", "Halal", "Vegetarian", "Vegan", "Pescatarian", "Keto", "Low carb"] as const;

const num = (s: string) => (s.trim() === "" || Number.isNaN(Number(s)) ? undefined : Number(s));

export default function Onboarding() {
  const { data, update } = useApp();
  const [step, setStep] = useState(0);
  const [personaId, setPersonaId] = useState(data.personaId ?? "maya");
  const [loading, setLoading] = useState(false);
  const [withMeals, setWithMeals] = useState(true);

  const p0 = data.profile;
  const [name, setName] = useState(p0?.name ?? "");
  const [age, setAge] = useState(p0?.age ? String(p0.age) : "");
  const [height, setHeight] = useState(p0?.heightCm ? String(p0.heightCm) : "");
  const [weight, setWeight] = useState(p0?.weightKg ? String(p0.weightKg) : "");
  const [goal, setGoal] = useState(p0?.goal ?? "General fitness");
  const [experience, setExperience] = useState(p0?.experience ?? "Beginner");
  const [days, setDays] = useState<number[]>(p0?.preferredDays ?? [1, 3, 5]);
  const [time, setTime] = useState(p0?.preferredTime ?? "18:00");
  const [minutes, setMinutes] = useState(String(p0?.sessionMinutes ?? 60));
  const [equipment, setEquipment] = useState(p0?.equipment ?? "Full gym");
  const [injuries, setInjuries] = useState(p0?.injuries ?? "");
  const [diet, setDiet] = useState(p0?.diet ?? "No preference");
  const [allergies, setAllergies] = useState(p0?.allergies ?? "");
  const [notes, setNotes] = useState(p0?.notes ?? "");

  const persona = personaById(personaId);
  const toggleDay = (d: number) =>
    setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d].sort()));

  async function finish() {
    if (days.length === 0) {
      Alert.alert("Pick at least one gym day");
      return;
    }
    const profile: Profile = {
      name: name.trim(),
      age: num(age),
      heightCm: num(height),
      weightKg: num(weight),
      goal,
      experience,
      daysPerWeek: days.length,
      preferredDays: days,
      preferredTime: /^\d{1,2}:\d{2}$/.test(time.trim()) ? time.trim() : "18:00",
      sessionMinutes: Math.max(10, Math.min(180, num(minutes) ?? 60)),
      equipment,
      injuries: injuries.trim(),
      diet,
      allergies: allergies.trim(),
      notes: notes.trim(),
    };
    setLoading(true);
    try {
      const [workoutPlan, nudges, mealPlan] = await Promise.all([
        api.workoutPlan(personaId, profile),
        api.nudges(personaId, profile),
        withMeals ? api.mealPlan(personaId, profile) : Promise.resolve(null),
      ]);
      const saved = await update({
        personaId,
        profile,
        workoutPlan,
        nudges,
        mealPlan,
        chat: [
          ...data.chat,
          {
            role: "assistant",
            content: `${data.chat.length ? "Your plan is updated" : `${persona.intro}\n\nYour plan is ready`}: ${workoutPlan.summary}`,
          },
        ],
      });
      await ensureNotificationPermission();
      await rescheduleGymNotifications(saved);
      router.replace("/chat");
    } catch (err) {
      Alert.alert("Couldn't build your plan", err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ padding: 20 }} keyboardShouldPersistTaps="handled">
        <Text style={{ color: colors.muted, marginBottom: 8 }}>Step {step + 1} of 4</Text>

        {step === 0 && (
          <>
            <Title>Choose your AI trainer</Title>
            <Body muted>You can switch trainers any time.</Body>
            <View style={{ height: 16 }} />
            {PERSONAS.map((p) => (
              <Pressable key={p.id} onPress={() => setPersonaId(p.id)}>
                <Card style={personaId === p.id ? { borderColor: p.color, borderWidth: 2 } : undefined}>
                  <Text style={{ fontSize: 28 }}>{p.emoji}</Text>
                  <Text style={{ color: colors.text, fontSize: 18, fontWeight: "700" }}>{p.name}</Text>
                  <Body muted>{p.tagline}</Body>
                  <View style={{ height: 6 }} />
                  <Body>“{p.intro}”</Body>
                </Card>
              </Pressable>
            ))}
            <Button label={`Train with ${persona.name}`} color={persona.color} onPress={() => setStep(1)} />
          </>
        )}

        {step === 1 && (
          <>
            <Title>About you</Title>
            <Field label="First name" value={name} onChangeText={setName} placeholder="Alex" />
            <View style={{ flexDirection: "row", gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Field label="Age" value={age} onChangeText={setAge} keyboardType="number-pad" />
              </View>
              <View style={{ flex: 1 }}>
                <Field label="Height (cm)" value={height} onChangeText={setHeight} keyboardType="number-pad" />
              </View>
              <View style={{ flex: 1 }}>
                <Field label="Weight (kg)" value={weight} onChangeText={setWeight} keyboardType="decimal-pad" />
              </View>
            </View>
            <Label>Main goal</Label>
            <Chips options={GOALS} selected={[goal as (typeof GOALS)[number]]} onToggle={setGoal} />
            <Label>Experience</Label>
            <Chips options={LEVELS} selected={[experience as (typeof LEVELS)[number]]} onToggle={setExperience} />
            <Field
              label="Injuries or limitations (optional)"
              value={injuries}
              onChangeText={setInjuries}
              placeholder="e.g. bad left knee"
            />
            <Button label="Next" onPress={() => setStep(2)} />
            <Button label="Back" variant="secondary" onPress={() => setStep(0)} />
          </>
        )}

        {step === 2 && (
          <>
            <Title>Your gym schedule</Title>
            <Label>Which days can you go?</Label>
            <Chips options={[0, 1, 2, 3, 4, 5, 6]} selected={days} onToggle={toggleDay} render={(d) => DAY_SHORT[d]} />
            <Field label="Usual workout time (24h, HH:MM)" value={time} onChangeText={setTime} placeholder="18:00" />
            <Field label="Minutes per session" value={minutes} onChangeText={setMinutes} keyboardType="number-pad" />
            <Label>Equipment</Label>
            <Chips
              options={EQUIPMENT}
              selected={[equipment as (typeof EQUIPMENT)[number]]}
              onToggle={setEquipment}
            />
            <Button label="Next" onPress={() => setStep(3)} />
            <Button label="Back" variant="secondary" onPress={() => setStep(1)} />
          </>
        )}

        {step === 3 && (
          <>
            <Title>Food</Title>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
              <Body>Create a meal plan too</Body>
              <Switch value={withMeals} onValueChange={setWithMeals} />
            </View>
            {withMeals && (
              <>
                <Label>Diet</Label>
                <Chips options={DIETS} selected={[diet as (typeof DIETS)[number]]} onToggle={setDiet} />
                <Field label="Allergies (optional)" value={allergies} onChangeText={setAllergies} placeholder="e.g. peanuts" />
              </>
            )}
            <Field
              label="Anything else your trainer should know?"
              value={notes}
              onChangeText={setNotes}
              placeholder="e.g. I hate running, I want bigger arms"
              multiline
            />
            <Button label="Build my plan" color={persona.color} loading={loading} onPress={finish} />
            {loading && <Body muted>{persona.name} is putting your plan together. This can take a minute.</Body>}
            <Button label="Back" variant="secondary" disabled={loading} onPress={() => setStep(2)} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
