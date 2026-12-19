import { useState } from "react";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import { Body, Button, Card, Field, Title, colors } from "../../components/ui";
import { api } from "../../lib/api";
import { streak } from "../../lib/coachContext";
import { DAY_NAMES, DAY_SHORT, currentWeek, dateKey } from "../../lib/dates";
import { rescheduleGymNotifications } from "../../lib/notifications";
import { personaById } from "../../lib/personas";
import { useApp } from "../../lib/store";

export default function Plan() {
  const { data, update } = useApp();
  const persona = personaById(data.personaId);
  const plan = data.workoutPlan;
  const [open, setOpen] = useState<number | null>(new Date().getDay());
  const [feedback, setFeedback] = useState("");
  const [loading, setLoading] = useState(false);

  if (!plan || !data.profile) return null;
  const todayKey = dateKey();
  const sessions = [...plan.sessions].sort((a, b) => a.dayOfWeek - b.dayOfWeek);

  async function regenerate() {
    if (!data.profile || !data.personaId) return;
    setLoading(true);
    try {
      const workoutPlan = await api.workoutPlan(data.personaId, data.profile, feedback.trim());
      const saved = await update({ workoutPlan });
      await rescheduleGymNotifications(saved);
      setFeedback("");
    } catch (err) {
      Alert.alert("Couldn't update the plan", err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }}>
      <Card>
        <Title>This week</Title>
        <View style={{ flexDirection: "row", justifyContent: "space-between", marginVertical: 8 }}>
          {currentWeek().map((d) => {
            const key = dateKey(d);
            const planned = plan.sessions.some((s) => s.dayOfWeek === d.getDay());
            const done = !!data.attendance[key];
            const past = key < todayKey;
            const mark = done ? "✅" : planned ? (past ? "❌" : "🏋️") : "·";
            return (
              <View key={key} style={{ alignItems: "center", opacity: key === todayKey ? 1 : 0.8 }}>
                <Text style={{ color: key === todayKey ? persona.color : colors.muted, fontWeight: "700" }}>
                  {DAY_SHORT[d.getDay()]}
                </Text>
                <Text style={{ fontSize: 18, marginTop: 4, color: colors.muted }}>{mark}</Text>
              </View>
            );
          })}
        </View>
        <Body muted>
          Streak: {streak(data)} sessions · Gym at {data.profile.preferredTime}
        </Body>
      </Card>

      <Card>
        <Title>{plan.title}</Title>
        <Body>{plan.summary}</Body>
      </Card>

      {sessions.map((s) => {
        const expanded = open === s.dayOfWeek;
        return (
          <Pressable key={s.dayOfWeek} onPress={() => setOpen(expanded ? null : s.dayOfWeek)}>
            <Card style={s.dayOfWeek === new Date().getDay() ? { borderColor: persona.color } : undefined}>
              <Text style={{ color: persona.color, fontWeight: "700" }}>{DAY_NAMES[s.dayOfWeek]}</Text>
              <Text style={{ color: colors.text, fontSize: 17, fontWeight: "700" }}>
                {s.focus} · {s.durationMinutes} min
              </Text>
              {expanded && (
                <View style={{ marginTop: 10, gap: 10 }}>
                  <Body muted>Warm-up: {s.warmup}</Body>
                  {s.exercises.map((e, i) => (
                    <View key={i}>
                      <Text style={{ color: colors.text, fontWeight: "600" }}>
                        {e.name} — {e.sets} × {e.reps} · rest {e.restSeconds}s
                      </Text>
                      {!!e.notes && <Body muted>{e.notes}</Body>}
                    </View>
                  ))}
                  <Body muted>Cool-down: {s.cooldown}</Body>
                </View>
              )}
            </Card>
          </Pressable>
        );
      })}

      <Card>
        <Title>Progression</Title>
        <Body>{plan.progression}</Body>
        <View style={{ height: 8 }} />
        <Body muted>Rest days: {plan.restDayAdvice}</Body>
      </Card>

      <Card>
        <Title>Change the plan</Title>
        <Field
          label="What should change?"
          value={feedback}
          onChangeText={setFeedback}
          placeholder="e.g. more legs, no burpees, shorter sessions"
          multiline
        />
        <Button label="Rebuild my plan" color={persona.color} loading={loading} onPress={regenerate} />
      </Card>
    </ScrollView>
  );
}
