import { useState } from "react";
import { Alert, ScrollView, Text, View } from "react-native";
import { Body, Button, Card, Chips, Field, Title, colors } from "../../components/ui";
import { api } from "../../lib/api";
import { DAY_SHORT } from "../../lib/dates";
import { personaById } from "../../lib/personas";
import { useApp } from "../../lib/store";

export default function Meals() {
  const { data, update } = useApp();
  const persona = personaById(data.personaId);
  const plan = data.mealPlan;
  const [day, setDay] = useState(new Date().getDay());
  const [feedback, setFeedback] = useState("");
  const [loading, setLoading] = useState(false);

  async function generate() {
    if (!data.profile || !data.personaId) return;
    setLoading(true);
    try {
      const mealPlan = await api.mealPlan(data.personaId, data.profile, feedback.trim());
      await update({ mealPlan });
      setFeedback("");
    } catch (err) {
      Alert.alert("Couldn't build the meal plan", err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  if (!plan) {
    return (
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        <Card>
          <Title>No meal plan yet</Title>
          <Body muted>
            {persona.name} can build a 7-day meal plan around your goal ({data.profile?.goal}) and diet (
            {data.profile?.diet}).
          </Body>
          <View style={{ height: 10 }} />
          <Button label="Create my meal plan" color={persona.color} loading={loading} onPress={generate} />
        </Card>
      </ScrollView>
    );
  }

  const today = plan.days.find((d) => d.dayOfWeek === day);
  const total = today?.meals.reduce((sum, m) => sum + m.calories, 0) ?? 0;

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }}>
      <Card>
        <Title>{plan.dailyCalories} kcal / day</Title>
        <View style={{ flexDirection: "row", justifyContent: "space-between", marginVertical: 6 }}>
          <Macro label="Protein" value={plan.proteinG} color="#3DDC97" />
          <Macro label="Carbs" value={plan.carbsG} color="#4EA8DE" />
          <Macro label="Fat" value={plan.fatG} color="#F4A261" />
        </View>
        <Body muted>{plan.rationale}</Body>
      </Card>

      <Chips options={[0, 1, 2, 3, 4, 5, 6]} selected={[day]} onToggle={setDay} render={(d) => DAY_SHORT[d]} />

      {today?.meals.map((m, i) => (
        <Card key={i}>
          <Text style={{ color: persona.color, fontWeight: "700" }}>{m.slot}</Text>
          <Text style={{ color: colors.text, fontSize: 17, fontWeight: "700" }}>{m.name}</Text>
          <Body muted>{m.description}</Body>
          <Text style={{ color: colors.muted, marginTop: 6 }}>
            {m.calories} kcal · {m.proteinG} g protein
          </Text>
        </Card>
      ))}
      {today && <Body muted>Day total: {total} kcal</Body>}

      <Card style={{ marginTop: 12 }}>
        <Title>Grocery list</Title>
        {plan.groceryList.map((g, i) => (
          <Body key={i}>• {g}</Body>
        ))}
      </Card>

      <Card>
        <Title>Tips</Title>
        {plan.tips.map((t, i) => (
          <Body key={i}>• {t}</Body>
        ))}
      </Card>

      <Card>
        <Title>Change the meal plan</Title>
        <Field
          label="What should change?"
          value={feedback}
          onChangeText={setFeedback}
          placeholder="e.g. cheaper meals, no fish, more Egyptian food"
          multiline
        />
        <Button label="Rebuild meal plan" color={persona.color} loading={loading} onPress={generate} />
      </Card>
    </ScrollView>
  );
}

function Macro({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <View style={{ alignItems: "center", flex: 1 }}>
      <Text style={{ color, fontSize: 20, fontWeight: "700" }}>{value} g</Text>
      <Text style={{ color: colors.muted }}>{label}</Text>
    </View>
  );
}
