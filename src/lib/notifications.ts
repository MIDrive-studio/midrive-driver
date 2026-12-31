import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";
import { supabase } from "@/lib/supabase";

// The app's notification list -- the bell on Home. The portal writes a row to
// driver_notifications every time it tells drivers something (a new
// availability request, a new scorecard, a payslip; lib/push/drivers.ts
// there), as well as sending the phone notification. Unlike the push, this
// always arrives: it's just there the next time the app is opened.

export type DriverNotification = {
  id: string;
  type: string;
  title: string;
  body: string;
  created_at: string;
  read_at: string | null;
};

/** Which tab a notification is about -- the same mapping as tapping a push (_layout.tsx). */
export function notificationTab(type: string): "/(tabs)/availability" | "/(tabs)/payroll" | "/(tabs)/performance" | "/(tabs)/home" | "/escalations" | "/complete-profile" {
  if (type === "availability_request") return "/(tabs)/availability";
  if (type === "payslip") return "/(tabs)/payroll";
  if (type === "scorecard") return "/(tabs)/performance";
  // Customer escalations have their own screen; see escalations.tsx.
  if (type === "escalation") return "/escalations";
  // A bank details or address change the office approved or rejected.
  if (type === "details") return "/complete-profile";
  return "/(tabs)/home";
}

export async function loadNotifications(): Promise<DriverNotification[] | null> {
  const { data, error } = await supabase
    .from("driver_notifications")
    .select("id, type, title, body, created_at, read_at")
    .order("created_at", { ascending: false })
    .limit(50);
  return error ? null : ((data ?? []) as DriverNotification[]);
}

export async function markAllRead(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await supabase.from("driver_notifications").update({ read_at: new Date().toISOString() }).in("id", ids).is("read_at", null);
}

const FOREGROUND_RECHECK_MS = 60_000;

/** Unread count for the bell, rechecked when Home comes back into view and when the app returns to the foreground. */
export function useUnreadNotifications(): number {
  const [unread, setUnread] = useState(0);
  const lastChecked = useRef(0);

  const check = useCallback(async () => {
    lastChecked.current = Date.now();
    const { count, error } = await supabase.from("driver_notifications").select("id", { count: "exact", head: true }).is("read_at", null);
    // A count that can't be read leaves the badge as it was rather than clearing it.
    if (!error) setUnread(count ?? 0);
  }, []);

  // Back on Home after reading the list: the badge should be gone at once.
  useFocusEffect(
    useCallback(() => {
      void check();
    }, [check])
  );

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next !== "active") return;
      if (Date.now() - lastChecked.current < FOREGROUND_RECHECK_MS) return;
      void check();
    });
    return () => subscription.remove();
  }, [check]);

  return unread;
}

/**
 * Opening the tab a notification is about counts as reading it: a driver who
 * goes straight to Availability after a request shouldn't still find it
 * unread under the bell. Called at the top of each of those tabs.
 */
export function useMarkReadOnFocus(type: "availability_request" | "payslip" | "scorecard" | "escalation"): void {
  useFocusEffect(
    useCallback(() => {
      // A query only runs once awaited -- .then() sends it.
      supabase
        .from("driver_notifications")
        .update({ read_at: new Date().toISOString() })
        .eq("type", type)
        .is("read_at", null)
        .then(() => {});
    }, [type])
  );
}
