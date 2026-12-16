import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { portalGet } from "@/lib/portal-api";

// "Your record" on Customer escalations: the driver's own escalations per week
// over the last 12 weeks, and the last 8 weeks against the 8 before, so they
// can see whether it's getting better. From the portal's
// /api/driver/escalation-trend (numbers only), counted the same way as the
// office's Trends. Hidden if it can't be loaded -- it's extra, not essential.
//
// Deliberately no limits or consequences here: that's company policy, not yet
// decided (Dec 2026).

type Trend = { windowWeeks: number; last: number; previous: number; weeks: { weekStart: string; count: number }[] };

const BAR_AREA = 56;
const shortDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export function EscalationRecord() {
  const [trend, setTrend] = useState<Trend | null>(null);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      void portalGet<Trend>("/api/driver/escalation-trend").then((result) => {
        if (!cancelled && result.ok) setTrend(result.value);
      });
      return () => {
        cancelled = true;
      };
    }, [])
  );

  if (!trend) return null;
  const max = Math.max(1, ...trend.weeks.map((w) => w.count));
  const better = trend.last < trend.previous;
  const worse = trend.last > trend.previous;

  return (
    <View
      className="mb-4 rounded-xl border border-slate-200 bg-white p-4"
      accessible
      accessibilityLabel={`Your record: ${trend.last} customer escalations in the last ${trend.windowWeeks} weeks, ${trend.previous} in the ${trend.windowWeeks} weeks before.`}
    >
      <Text className="text-sm font-semibold text-slate-900">Your record</Text>
      <View className="mt-2 flex-row items-baseline">
        <Text className="text-2xl font-bold text-slate-900">{trend.last}</Text>
        <Text className="ml-2 text-sm text-slate-500">in the last {trend.windowWeeks} weeks</Text>
      </View>
      <Text className={`text-xs ${worse ? "text-red-600" : better ? "text-emerald-700" : "text-slate-500"}`}>
        {trend.previous} in the {trend.windowWeeks} weeks before{worse ? " — going up" : better ? " — going down" : ""}
      </Text>

      <View className="mt-3 flex-row items-end" style={{ height: BAR_AREA }}>
        {trend.weeks.map((w) => (
          <View key={w.weekStart} className="flex-1 items-center justify-end" style={{ height: BAR_AREA }}>
            {w.count > 0 ? <Text className="mb-0.5 text-[10px] text-slate-500">{w.count}</Text> : null}
            <View
              className={w.count > 0 ? "w-3 rounded-t bg-marine-600" : "w-3 bg-slate-200"}
              style={{ height: w.count > 0 ? Math.max(4, (w.count / max) * (BAR_AREA - 14)) : 2 }}
            />
          </View>
        ))}
      </View>
      <View className="mt-1 flex-row justify-between">
        <Text className="text-[10px] text-slate-400">{shortDate(trend.weeks[0].weekStart)}</Text>
        <Text className="text-[10px] text-slate-400">This week</Text>
      </View>
      <Text className="mt-2 text-[11px] text-slate-400">Customer escalations per week, by the week of the delivery. Ones removed on appeal don&apos;t count.</Text>
    </View>
  );
}
