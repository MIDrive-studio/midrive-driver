import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import RangeCalendar from "@/components/range-calendar";
import { Feather } from "@expo/vector-icons";
import { portalPost } from "@/lib/portal-api";
import { todayISODate } from "@/lib/dates";

// "Request holiday", at the bottom of Availability (the user, 22 Dec 2026):
// ask ahead of any availability request; the site's admin accepts, amends or
// rejects it on the Rota (portal /api/driver/holiday-requests). Same as the
// web portal's components/driver/HolidayRequestSection.tsx.

export type HolidayRequest = {
  id: string;
  start_date: string;
  end_date: string;
  note: string | null;
  status: "pending" | "approved" | "rejected" | "withdrawn";
  approved_start: string | null;
  approved_end: string | null;
  decision_note: string | null;
};

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fromIso = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
};
const day = (s: string) => fromIso(s).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
const nights = (a: string, b: string) => Math.round((fromIso(b).getTime() - fromIso(a).getTime()) / 86400000) + 1;
const tomorrowIso = () => {
  const d = fromIso(todayISODate());
  d.setDate(d.getDate() + 1);
  return iso(d);
};

export default function HolidayRequestSection({ requests, onChanged }: { requests: HolidayRequest[]; onChanged: () => Promise<void> }) {
  const tomorrow = tomorrowIso();
  const [open, setOpen] = useState(false);
  // Picked on one calendar: first tap the first day, then the last.
  const [start, setStart] = useState<string | null>(null);
  const [end, setEnd] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function post(body: unknown) {
    setBusy(true);
    setError(null);
    const result = await portalPost("/api/driver/holiday-requests", body);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    await onChanged();
    return true;
  }

  const shown = requests.filter((r) => (r.approved_end ?? r.end_date) >= todayISODate() || r.status === "pending");

  return (
    <View className="mt-6 border-t border-slate-200 pt-5">
      <View className="mb-3 flex-row items-center justify-between">
        <View className="flex-row items-center gap-2">
          <Feather name="sun" size={16} color="#0284c7" />
          <Text className="text-base font-bold text-slate-900">Holiday</Text>
        </View>
        {!open && (
          <Pressable onPress={() => { setOpen(true); setError(null); }} className="rounded-lg bg-slate-900 px-4 py-2">
            <Text className="text-sm font-semibold text-white">Request holiday</Text>
          </Pressable>
        )}
      </View>

      {open && (
        <View className="mb-3 gap-3 rounded-lg border border-slate-200 bg-white p-4">
          <RangeCalendar
            start={start}
            end={end}
            minDate={tomorrow}
            onChange={(s1, e1) => {
              setStart(s1);
              setEnd(e1);
            }}
          />
          {start ? (
            <Text className="text-center text-sm font-semibold text-slate-900">
              {day(start)}
              {end && end !== start ? ` – ${day(end)}` : ""} · {nights(start, end ?? start)} day{nights(start, end ?? start) === 1 ? "" : "s"}
            </Text>
          ) : null}
          <View>
            <Text className="mb-1 text-xs font-medium text-slate-500">Note for your manager (optional)</Text>
            <TextInput value={note} onChangeText={setNote} multiline maxLength={500} className="min-h-[60px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900" />
          </View>
          {error && <Text className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</Text>}
          <View className="flex-row justify-end gap-2">
            <Pressable onPress={() => setOpen(false)} disabled={busy} className="rounded-lg border border-slate-300 px-4 py-2">
              <Text className="text-sm text-slate-700">Cancel</Text>
            </Pressable>
            <Pressable
              onPress={async () => {
                if (await post({ start, end: end ?? start, note })) {
                  setOpen(false);
                  setNote("");
                  setStart(null);
                  setEnd(null);
                }
              }}
              disabled={busy || !start}
              className="rounded-lg bg-slate-900 px-4 py-2 disabled:opacity-40"
            >
              <Text className="text-sm font-semibold text-white">{busy ? "Sending..." : "Send request"}</Text>
            </Pressable>
          </View>
        </View>
      )}

      {!open && error && <Text className="mb-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</Text>}

      {shown.length > 0 ? (
        shown.map((r) => {
          const booked = r.status === "approved";
          const from = booked ? r.approved_start ?? r.start_date : r.start_date;
          const to = booked ? r.approved_end ?? r.end_date : r.end_date;
          const amended = booked && (from !== r.start_date || to !== r.end_date);
          return (
            <View key={r.id} className="mb-2 rounded-lg border border-slate-200 bg-white px-4 py-3">
              <View className="flex-row items-center justify-between">
                <Text className="font-semibold text-slate-900">
                  {day(from)} – {day(to)}
                </Text>
                <Text
                  className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                    booked ? "bg-green-100 text-green-800" : r.status === "pending" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {booked ? "Booked" : r.status === "pending" ? "Waiting" : r.status === "rejected" ? "Not accepted" : "Withdrawn"}
                </Text>
              </View>
              {amended && <Text className="mt-1 text-xs text-slate-500">You asked for {day(r.start_date)} – {day(r.end_date)}; your manager changed the dates.</Text>}
              {r.decision_note ? <Text className="mt-1 text-xs text-slate-500">&ldquo;{r.decision_note}&rdquo;</Text> : null}
              {r.status === "pending" && (
                <Pressable onPress={() => post({ action: "withdraw", id: r.id })} disabled={busy} className="mt-1 self-start">
                  <Text className="text-xs font-semibold text-slate-800 underline">Withdraw request</Text>
                </Pressable>
              )}
            </View>
          );
        })
      ) : !open ? (
        <Text className="text-xs text-slate-400">Ask for holiday here before your manager sends the availability request. Once it&apos;s accepted, those days are set to OFF for you.</Text>
      ) : null}
    </View>
  );
}
