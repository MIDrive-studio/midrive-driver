import { useEffect } from "react";
import { AppState, Platform } from "react-native";
import Constants from "expo-constants";
import * as Updates from "expo-updates";
import { portalPost } from "@/lib/portal-api";

// Tells the portal the driver signed in to or opened the app (the user,
// 22 Dec 2026), for Driver Activity on their profile. The portal keeps at
// most one "opened" every 15 minutes. Never shown to the driver and never
// allowed to get in the way: a failure is ignored.

export function pingActivity(event: "signed_in" | "opened" | "viewed_performance"): void {
  const version = `${Constants.expoConfig?.version ?? "?"}${Updates.updateId ? ` (${Updates.updateId.slice(0, 8)})` : ""}`;
  const platform = Platform.OS === "ios" ? "iPhone" : Platform.OS === "android" ? "Android" : Platform.OS;
  void portalPost("/api/driver/activity", { event, source: "app", version, platform }).catch(() => undefined);
}

/** "Opened the app" now, and each time it comes back to the front. */
export function useActivityPing(): void {
  useEffect(() => {
    pingActivity("opened");
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") pingActivity("opened");
    });
    return () => sub.remove();
  }, []);
}
