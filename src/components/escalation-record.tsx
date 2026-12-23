import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { portalGet } from "@/lib/portal-api";

// "Your record" on Customer escalations: how close the driver is to the
// company's limit, and their escalations per week over the last 12 weeks.
// From the portal's /api/driver/escalation-trend (numbers only), counted the
// same way as the office's Trends. Hidden if it can't be loaded -- it's extra,
// not essential.
//
// The limit (the user, 23 Dec 2026): 3 in 8 weeks brings a 1-to-1 meeting with
// their manager. Escalations removed on appeal don't count; one being appealed
// counts until Amazon removes it. Each stops counting 8 weeks after the week of
// the delivery.

type Limit = { count: number; limit: number; level: "clear" | "ok" | "warn" | "reached"; nextDropOn: string | null };
type Trend = { windowWeeks: number; last: number; previous: number; weeks: { weekStart: string; count: number }[]; limit?: Limit };

const BAR_AREA = 56;
const shortDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

const TONE = {
  clear: { box: "border-emerald-200 bg-emerald-50", text: "text-emerald-800", dot: "bg-emerald-500" },
  ok: { box: "border-slate-200 bg-slate-50", text: "text-slate-700", dot: "bg-marine-600" },
  warn: { box: "border-amber-200 bg-amber-50", text: "text-amber-900", dot: "bg-amber-500" },
  reached: { box: "border-red-200 bg-red-50", text: "text-red-800", dot: "bg-red-600" },
} as const;

function limitMessage(l: Limit, weeks: number): string {
  if (l.level === "clear") return `No customer escalations in the last ${weeks} weeks. Keep it up.`;
  if (l.level === "reached") return `You've reached the limit of ${l.limit} in ${weeks} weeks. Your manager will arrange a 1-to-1 meeting with you.`;
  const left = l.limit - l.count;
  if (l.level === "warn") return `${left === 1 ? "One more" : `${left} more`} in the next few weeks and you'll reach the limit of ${l.limit}, which means a 1-to-1 meeting with your manager.`;
  return `The limit is ${l.limit} in ${weeks} weeks. At ${l.limit}, you'll have a 1-to-1 meeting with your manager.`;
}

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
  const limit = trend.limit;
  const tone = limit ? TONE[limit.level] : TONE.ok;

  return (
    <View
      className="mb-4 rounded-xl border border-slate-200 bg-white p-4"
      accessible
      accessibilityLabel={
        limit
          ? `Your record: ${limit.count} of ${limit.limit} customer escalations in the last ${trend.windowWeeks} weeks. ${limitMessage(limit, trend.windowWeeks)}`
          : `Your record: ${trend.last} customer escalations in the last ${trend.windowWeeks} weeks.`
      }
    >
      <Text className="text-sm font-semibold text-slate-900">Your record</Text>

      {limit ? (
        <View className={`mt-2 rounded-lg border p-3 ${tone.box}`}>
          <View className="flex-row items-center justify-between">
            <View className="flex-row items-baseline">
              <Text className={`text-2xl font-bold ${tone.text}`}>{limit.count}</Text>
              <Text className={`ml-1 text-sm ${tone.text}`}>
                of {limit.limit} in the last {trend.windowWeeks} weeks
              </Text>
            </View>
            <View className="flex-row">
              {Array.from({ length: limit.limit }, (_, i) => (
                <View key={i} className={`ml-1.5 h-3 w-3 rounded-full ${i < limit.count ? tone.dot : "bg-slate-200"}`} />
              ))}
            </View>
          </View>
          <Text className={`mt-1.5 text-xs leading-4 ${tone.text}`}>{limitMessage(limit, trend.windowWeeks)}</Text>
          {limit.nextDropOn ? <Text className="mt-1 text-xs text-slate-500">Your oldest one stops counting on {shortDate(limit.nextDropOn)}.</Text> : null}
        </View>
      ) : (
        <View className="mt-2 flex-row items-baseline">
          <Text className="text-2xl font-bold text-slate-900">{trend.last}</Text>
          <Text className="ml-2 text-sm text-slate-500">in the last {trend.windowWeeks} weeks</Text>
        </View>
      )}

      <Text className="mt-3 text-xs font-medium text-slate-600">Last 12 weeks</Text>
      <View className="mt-1 flex-row items-end" style={{ height: BAR_AREA }}>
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
      <Text className="mt-2 text-[11px] leading-4 text-slate-400">
        Customer escalations per week, by the week of the delivery. Ones removed on appeal don&apos;t count; one being appealed counts until Amazon removes it. Each one stops counting {trend.windowWeeks} weeks after its delivery week.
      </Text>
    </View>
  );
}
