import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";

// A month calendar for picking a date range in one go (the user, 22 Dec 2026,
// holiday requests): tap the first day, then the last, without leaving the
// calendar; every day in between is highlighted. Tapping again starts a new
// range. Plain JavaScript -- no native module -- so it works on every app
// version an over-the-air update reaches.

type Props = {
  start: string | null; // yyyy-mm-dd
  end: string | null;
  /** Earliest day that can be picked. */
  minDate: string;
  onChange: (start: string | null, end: string | null) => void;
};

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const parts = (s: string) => s.split("-").map(Number) as [number, number, number];

export default function RangeCalendar({ start, end, minDate, onChange }: Props) {
  const [y0, m0] = parts(start ?? minDate);
  const [year, setYear] = useState(y0);
  const [month, setMonth] = useState(m0 - 1); // 0-based

  const first = new Date(Date.UTC(year, month, 1));
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7; // Monday first
  const cells: (number | null)[] = [...Array(lead).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);

  const [minY, minM] = parts(minDate);
  const canGoBack = year > minY || (year === minY && month > minM - 1);
  const title = first.toLocaleDateString("en-GB", { timeZone: "UTC", month: "long", year: "numeric" });

  function step(delta: number) {
    const d = new Date(Date.UTC(year, month + delta, 1));
    setYear(d.getUTCFullYear());
    setMonth(d.getUTCMonth());
  }

  function tap(date: string) {
    // No range yet, or a finished one: this is a new first day.
    if (!start || end) return onChange(date, null);
    // Before the first day: start again from here.
    if (date < start) return onChange(date, null);
    onChange(start, date);
  }

  const last = end ?? start;
  return (
    <View className="rounded-lg border border-slate-200 bg-white p-3">
      <View className="mb-2 flex-row items-center justify-between">
        <Pressable onPress={() => canGoBack && step(-1)} disabled={!canGoBack} hitSlop={10} className="p-1 disabled:opacity-30" accessibilityLabel="Previous month">
          <Feather name="chevron-left" size={20} color="#0f172a" />
        </Pressable>
        <Text className="text-sm font-bold text-slate-900">{title}</Text>
        <Pressable onPress={() => step(1)} hitSlop={10} className="p-1" accessibilityLabel="Next month">
          <Feather name="chevron-right" size={20} color="#0f172a" />
        </Pressable>
      </View>

      <View className="flex-row">
        {WEEKDAYS.map((w) => (
          <Text key={w} className="flex-1 pb-1 text-center text-[11px] font-semibold text-slate-400">
            {w}
          </Text>
        ))}
      </View>

      {Array.from({ length: cells.length / 7 }, (_, row) => (
        <View key={row} className="flex-row">
          {cells.slice(row * 7, row * 7 + 7).map((d, i) => {
            if (d === null) return <View key={i} className="h-10 flex-1" />;
            const date = iso(year, month, d);
            const disabled = date < minDate;
            const isEdge = date === start || date === last;
            const inRange = start && last && date > start && date < last;
            // The band runs edge to edge between the two ends.
            const band = inRange || (end && isEdge && start !== end);
            const bandLeft = band && date !== start;
            const bandRight = band && date !== last;
            return (
              <Pressable key={i} onPress={() => !disabled && tap(date)} disabled={disabled} className="h-10 flex-1 justify-center" accessibilityLabel={date}>
                {band ? (
                  <View
                    className={`absolute inset-y-1 bg-sky-100 ${bandLeft ? "left-0" : "left-1/2"} ${bandRight ? "right-0" : "right-1/2"}`}
                  />
                ) : null}
                <View className={`mx-auto h-8 w-8 items-center justify-center rounded-full ${isEdge ? "bg-sky-600" : ""}`}>
                  <Text className={`text-sm ${disabled ? "text-slate-300" : isEdge ? "font-bold text-white" : inRange ? "font-semibold text-sky-900" : "text-slate-800"}`}>
                    {d}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}

      <Text className="mt-2 text-center text-xs text-slate-500">
        {!start ? "Tap the first day of your holiday" : !end ? "Now tap the last day" : "Tap a day to start again"}
      </Text>
    </View>
  );
}
