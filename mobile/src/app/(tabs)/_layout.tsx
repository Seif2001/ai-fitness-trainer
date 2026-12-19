import { Tabs } from "expo-router/tabs";
import { Text } from "react-native";
import { colors } from "../../components/ui";
import { personaById } from "../../lib/personas";
import { useApp } from "../../lib/store";

const icon = (glyph: string) => () => <Text style={{ fontSize: 20 }}>{glyph}</Text>;

export default function TabsLayout() {
  const { data } = useApp();
  const persona = personaById(data.personaId);
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.bg },
        headerTintColor: colors.text,
        tabBarStyle: { backgroundColor: colors.card, borderTopColor: colors.border },
        tabBarActiveTintColor: persona.color,
        tabBarInactiveTintColor: colors.muted,
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      <Tabs.Screen name="chat" options={{ title: persona.name, tabBarLabel: "Coach", tabBarIcon: icon(persona.emoji) }} />
      <Tabs.Screen name="plan" options={{ title: "Workout plan", tabBarLabel: "Plan", tabBarIcon: icon("🏋️") }} />
      <Tabs.Screen name="meals" options={{ title: "Meal plan", tabBarLabel: "Meals", tabBarIcon: icon("🥗") }} />
      <Tabs.Screen name="gym" options={{ title: "Gym check-in", tabBarLabel: "Gym", tabBarIcon: icon("📍") }} />
    </Tabs>
  );
}
