import { router } from "expo-router";
import * as Location from "expo-location";
import { useEffect, useState } from "react";
import { Alert, ScrollView, View } from "react-native";
import { Body, Button, Card, Chips, Field, Label, Title } from "../../components/ui";
import { api } from "../../lib/api";
import { streak } from "../../lib/coachContext";
import { DAY_NAMES, dateKey } from "../../lib/dates";
import {
  GEOFENCE_TASK,
  MIN_VISIT_MINUTES,
  checkInNow,
  currentCoords,
  startGymGeofence,
  stopGymGeofence,
  type GeofenceStatus,
} from "../../lib/geofence";
import { rescheduleGymNotifications } from "../../lib/notifications";
import { PERSONAS, personaById } from "../../lib/personas";
import { useApp } from "../../lib/store";
import type { Gym as GymType } from "../../lib/types";

const RADII = [75, 150, 300] as const;

export default function Gym() {
  const { data, update, reload, reset } = useApp();
  const persona = personaById(data.personaId);
  const [name, setName] = useState(data.gym?.name ?? "");
  const [address, setAddress] = useState("");
  const [radius, setRadius] = useState<number>(data.gym?.radius ?? 150);
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<GeofenceStatus | null>(null);

  useEffect(() => {
    Location.hasStartedGeofencingAsync(GEOFENCE_TASK)
      .then((on) => setStatus(on ? "active" : data.gym ? "foreground-only" : null))
      .catch(() => setStatus(data.gym ? "foreground-only" : null));
  }, [data.gym]);

  async function saveGym(coords: { latitude: number; longitude: number }) {
    const gym: GymType = { name: name.trim() || "My gym", latitude: coords.latitude, longitude: coords.longitude, radius };
    const saved = await update({ gym });
    setStatus(await startGymGeofence(gym));
    await rescheduleGymNotifications(saved);
  }

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label);
    try {
      await fn();
    } catch (err) {
      Alert.alert("Something went wrong", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  const useHere = () => run("here", async () => saveGym(await currentCoords()));

  const useAddress = () =>
    run("address", async () => {
      await Location.requestForegroundPermissionsAsync();
      const [hit] = await Location.geocodeAsync(address.trim());
      if (!hit) throw new Error("Couldn't find that address. Try adding the city.");
      await saveGym(hit);
    });

  const checkIn = () =>
    run("checkin", async () => {
      if (!data.gym) return;
      const result = await checkInNow(data.gym);
      if (result.ok) {
        await reload();
        Alert.alert(`${persona.emoji} Checked in!`, "Workout logged for today.");
      } else {
        Alert.alert("Not at your gym", `You're about ${Math.round(result.distance)} m away from ${data.gym.name}.`);
      }
    });

  const switchTrainer = (id: string) =>
    run("persona", async () => {
      if (!data.profile || id === data.personaId) return;
      const nudges = await api.nudges(id, data.profile);
      const p = personaById(id);
      const saved = await update({
        personaId: id,
        nudges,
        chat: [...data.chat, { role: "assistant", content: p.intro }],
      });
      await rescheduleGymNotifications(saved);
    });

  const startOver = () =>
    Alert.alert("Start over?", "This deletes your plans, chat and check-ins, on this phone and on the server.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          await stopGymGeofence();
          await reset();
          router.replace("/onboarding");
        },
      },
    ]);

  const history = Object.keys(data.attendance).sort().reverse().slice(0, 10);
  const checkedInToday = !!data.attendance[dateKey()];

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      <Card>
        <Title>{data.gym ? data.gym.name : "Set your gym"}</Title>
        {data.gym ? (
          <>
            <Body muted>
              {status === "active"
                ? `Automatic check-in is on. Stay ${MIN_VISIT_MINUTES}+ minutes and your workout is logged, even with the app closed.`
                : "Automatic check-in is off (needs “Always” location access and a development build). You can still check in manually."}
            </Body>
            <View style={{ height: 8 }} />
            <Button
              label={checkedInToday ? "✅ Checked in today" : "I'm at the gym — check me in"}
              color={persona.color}
              disabled={checkedInToday}
              loading={busy === "checkin"}
              onPress={checkIn}
            />
          </>
        ) : (
          <Body muted>
            {persona.name} uses your gym's location to confirm you actually went. Set it once and check-ins happen
            automatically.
          </Body>
        )}
      </Card>

      <Card>
        <Title>{data.gym ? "Change gym location" : "Gym location"}</Title>
        <Field label="Gym name" value={name} onChangeText={setName} placeholder="e.g. Gold's Gym Maadi" />
        <Label>Check-in radius</Label>
        <Chips options={RADII} selected={[radius as (typeof RADII)[number]]} onToggle={setRadius} render={(r) => `${r} m`} />
        <Button label="I'm at my gym now — use this spot" loading={busy === "here"} onPress={useHere} />
        <Field label="…or search an address" value={address} onChangeText={setAddress} placeholder="Street, city" />
        <Button
          label="Use this address"
          variant="secondary"
          disabled={!address.trim()}
          loading={busy === "address"}
          onPress={useAddress}
        />
      </Card>

      <Card>
        <Title>Attendance</Title>
        <Body>Streak: {streak(data)} sessions · Total check-ins: {Object.keys(data.attendance).length}</Body>
        <View style={{ height: 6 }} />
        {history.length === 0 ? (
          <Body muted>No check-ins yet.</Body>
        ) : (
          history.map((k) => (
            <Body key={k} muted>
              {DAY_NAMES[new Date(`${k}T12:00:00`).getDay()]} {k} · {new Date(data.attendance[k]).toTimeString().slice(0, 5)}
            </Body>
          ))
        )}
      </Card>

      <Card>
        <Title>Your trainer</Title>
        <Chips
          options={PERSONAS.map((p) => p.id)}
          selected={[data.personaId ?? ""]}
          onToggle={switchTrainer}
          render={(id) => `${personaById(id).emoji} ${personaById(id).name}`}
        />
        {busy === "persona" && <Body muted>Switching trainer…</Body>}
        <Button label="Edit my profile and rebuild plans" variant="secondary" onPress={() => router.push("/onboarding")} />
        <Button label="Start over" variant="secondary" onPress={startOver} />
      </Card>
    </ScrollView>
  );
}
