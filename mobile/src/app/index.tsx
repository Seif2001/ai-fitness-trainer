import { Redirect } from "expo-router";
import { ActivityIndicator, View } from "react-native";
import { colors } from "../components/ui";
import { useApp } from "../lib/store";

export default function Index() {
  const { data, ready } = useApp();
  if (!ready) {
    return (
      <View style={{ flex: 1, justifyContent: "center", backgroundColor: colors.bg }}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }
  const onboarded = data.profile && data.personaId && data.workoutPlan;
  return <Redirect href={onboarded ? "/chat" : "/onboarding"} />;
}
