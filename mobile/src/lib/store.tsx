import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState } from "react-native";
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
    return next;
  }, []);

  const reset = useCallback(async () => {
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
