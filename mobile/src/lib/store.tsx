import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState } from "react-native";
import { api, attendanceToCheckIns } from "./api";
import { settlePendingVisit } from "./geofence";
import { rescheduleGymNotifications } from "./notifications";
import { EMPTY_DATA, loadData, saveData } from "./storage";
import type { AppData } from "./types";

type Ctx = {
  data: AppData;
  ready: boolean;
  update: (patch: Partial<AppData>) => Promise<AppData>;
  reload: () => Promise<void>;
  reset: () => Promise<void>;
};

const AppContext = createContext<Ctx | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AppData>(EMPTY_DATA);
  const [ready, setReady] = useState(false);
  const dataRef = useRef(data);
  dataRef.current = data;

  const reload = useCallback(async () => {
    // Count a gym visit that has lasted long enough, then pick up anything the
    // background geofence task wrote while the app was closed.
    await settlePendingVisit().catch(() => null);
    const fresh = await loadData();
    setData(fresh);
    setReady(true);
    await rescheduleGymNotifications(fresh).catch(() => {});
    // Back up gym visits to the server. Best effort: the app keeps working offline.
    if (fresh.profile) api.checkIns(attendanceToCheckIns(fresh.attendance)).catch(() => {});
  }, []);

  useEffect(() => {
    reload();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") reload();
    });
    return () => sub.remove();
  }, [reload]);

  const update = useCallback(async (patch: Partial<AppData>) => {
    // Re-read storage first so we never overwrite a check-in the background task just saved.
    const stored = await loadData();
    const next = { ...stored, ...patch };
    await saveData(next);
    setData(next);
    // Keep the server copy in step. Best effort: the trainer calls resend persona and profile anyway.
    if (("personaId" in patch || "profile" in patch) && next.profile) {
      api.saveMe(next.personaId, next.profile).catch(() => {});
    }
    if ("gym" in patch && next.profile) api.saveGym(next.gym).catch(() => {});
    return next;
  }, []);

  const reset = useCallback(async () => {
    // Delete the server account too. If offline, the old account is simply abandoned.
    await api.deleteAccount().catch(() => {});
    await saveData(EMPTY_DATA);
    setData(EMPTY_DATA);
    await rescheduleGymNotifications(EMPTY_DATA).catch(() => {});
  }, []);

  return (
    <AppContext.Provider value={{ data, ready, update, reload, reset }}>{children}</AppContext.Provider>
  );
}

export function useApp(): Ctx {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}
