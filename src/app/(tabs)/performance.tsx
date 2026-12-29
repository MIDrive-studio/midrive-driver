import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Animated, Modal, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { pingActivity } from "@/lib/activity-ping";
import { SafeAreaView } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { useAuth } from "@/lib/auth-context";
import { supabase } from "@/lib/supabase";
import { useMarkReadOnFocus } from "@/lib/notifications";
import { ScoreTrend } from "@/components/score-trend";
import { EscalationsCard } from "@/components/escalations-card";
import {
  performanceCoaching,
  type PerformanceCoaching,
  type CoachingTip,
  mentorScore,
  type MentorScore,
  type MentorDay,
  metricBreakdown,
  type MetricBreakdown,
  BREAKDOWN_METRIC_KEYS,
} from "@/lib/portal-api";
import {
  DRIVER_METRICS,
  TIER_LABEL,
  averageRank,
  bandMarks,
  change,
  direction,
  focusArea,
  metricAttainment,
  nextTarget,
  rankGained,
  tierFor,
  tierTally,
  weightOf,
  type Attainment,
  type Direction,
  type MetricKey,
  type MetricSpec,
  type Tier,
} from "@/lib/performance";
import type { PerformanceWeeklyDriver } from "@/types/performance";

const TIER_STYLE: Record<Tier, { chip: string; text: string; bar: string }> = {
  Fantastic_Plus: { chip: "bg-sky-400", text: "text-white", bar: "#38bdf8" },
  Fantastic: { chip: "bg-blue-700", text: "text-white", bar: "#1d4ed8" },
  Great: { chip: "bg-green-500", text: "text-white", bar: "#22c55e" },
  Fair: { chip: "bg-orange-400", text: "text-white", bar: "#fb923c" },
  Poor: { chip: "bg-red-600", text: "text-white", bar: "#dc2626" },
};

/**
 * How many weeks are fetched.
 *
 * Wide enough to hold a whole year of tiers plus the tail of the year before,
 * so week 1 still has a week before it to compare against. Two years of rows
 * for one driver is a small read; a year missing its first weeks because the
 * fetch stopped at twelve is a wrong answer.
 */
const HISTORY_WINDOW = 120;

/** How far back the average rank and the trend line look. */
const RANK_WINDOW = 12;

/**
 * The three colours a metric can wear, and where the cut-offs sit.
 *
 * The band is the share of that metric's points the week earned -- see
 * metricAttainment. Colour is never the only thing saying it: every tile
 * carries the same figure in words underneath.
 */
const ATTAINMENT_STYLE: Record<Attainment["band"], { border: string; dot: string; text: string }> = {
  strong: { border: "border-blue-300", dot: "bg-blue-600", text: "text-blue-700" },
  watch: { border: "border-amber-300", dot: "bg-amber-500", text: "text-amber-700" },
  short: { border: "border-red-300", dot: "bg-red-500", text: "text-red-600" },
};

/** The tier bar, in points. Fixed so nothing has to resolve a percentage height. */
const BAR_HEIGHT = 12;

function formatMetric(value: number | null | undefined, spec: MetricSpec): string {
  if (value == null) return "--";
  if (spec.unit === "percent") return `${value}%`;
  if (spec.unit === "count") return String(Math.round(value));
  return String(value);
}

export default function PerformanceScreen() {
  // Each time the tab is opened, for the owner's App impact (the portal keeps one every 15 minutes).
  useFocusEffect(
    useCallback(() => {
      pingActivity("viewed_performance");
    }, [])
  );
  useMarkReadOnFocus("scorecard");
  const { driver } = useAuth();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [weeks, setWeeks] = useState<PerformanceWeeklyDriver[]>([]);
  const [siteNames, setSiteNames] = useState<Record<string, string>>({});
  const [selectedSiteId, setSelectedSiteId] = useState<string | null>(null);
  // Scorecard bonus lines (one per week the site earned a bonus and the
  // driver drove there), reversed bonuses excluded.
  const [bonusLines, setBonusLines] = useState<{ year: number; week: number; site_id: string; amount: number; potential_amount: number }[] | null>(null);
  const [openMetric, setOpenMetric] = useState<MetricSpec | null>(null);
  const [mentorDetailOpen, setMentorDetailOpen] = useState(false);

  const load = useCallback(async () => {
    if (!driver) return;
    setLoadError(null);

    const [scores, pay, sites] = await Promise.all([
      supabase
        .from("performance_weekly_driver")
        .select("*")
        .eq("driver_id", driver.id)
        .order("year", { ascending: false })
        .order("week_number", { ascending: false })
        .limit(HISTORY_WINDOW),
      // The scorecard bonus is pay rather than performance, but it answers "did
      // the score do anything for me", which is the question this screen exists for.
      supabase
        .from("scorecard_bonus_drivers")
        .select("year, week, site_id, amount, potential_amount, scorecard_bonuses!inner(reversed_at)")
        .eq("driver_id", driver.id)
        .is("scorecard_bonuses.reversed_at", null),
      // Only ever needed to label a week that has a row at more than one
      // site -- the overwhelmingly common case never reads this map at all.
      supabase.from("sites").select("id, name").eq("company_id", driver.company_id),
    ]);

    if (scores.error) {
      setLoadError("Couldn't load your performance data. Check your connection and try again.");
      setLoading(false);
      setRefreshing(false);
      return;
    }

    setWeeks((scores.data as PerformanceWeeklyDriver[]) ?? []);

    if (!sites.error) {
      const map: Record<string, string> = {};
      for (const s of sites.data ?? []) map[s.id as string] = s.name as string;
      setSiteNames(map);
    }

    // A failed bonus read is not worth losing the whole screen over: the bonus
    // card just does not appear, as when there has been no bonus yet.
    if (!pay.error) {
      setBonusLines(
        ((pay.data ?? []) as { year: number; week: number; site_id: string; amount: number; potential_amount: number }[]).map((r) => ({
          year: r.year,
          week: r.week,
          site_id: r.site_id,
          amount: Number(r.amount) || 0,
          potential_amount: Number(r.potential_amount) || 0,
        }))
      );
    }

    setLoading(false);
    setRefreshing(false);
  }, [driver]);

  useEffect(() => {
    load();
  }, [load]);

  // Almost every driver has exactly one row per week, forever -- the id
  // alone identifies the week and nothing below needs to know site exists.
  // The exception is a week where the driver worked two sites and got two
  // scorecards: that week's own group has more than one row, and the chips
  // let the driver choose which one "counts" as the week's number below.
  // weeks is already ordered newest-first by the query, and Map preserves
  // insertion order, so this grouping doesn't need its own sort.
  const weekGroups = useMemo(() => {
    const groups = new Map<string, PerformanceWeeklyDriver[]>();
    for (const w of weeks) {
      const key = `${w.year}-${w.week_number}`;
      const bucket = groups.get(key);
      if (bucket) bucket.push(w);
      else groups.set(key, [w]);
    }
    return groups;
  }, [weeks]);

  const latestGroup = useMemo(() => weekGroups.values().next().value ?? [], [weekGroups]);

  const siteOptions = useMemo(
    () =>
      [...new Set(latestGroup.map((w) => w.site_id))].sort((a, b) =>
        (siteNames[a] ?? "").localeCompare(siteNames[b] ?? "")
      ),
    [latestGroup, siteNames]
  );

  // The default whenever nothing has been explicitly tapped: the driver's
  // own site when this week's cards include it, otherwise the first
  // alphabetically. A plain derived value rather than state synced from an
  // effect -- selectedSiteId itself stays null until a chip is actually
  // pressed, so there is never a stale choice to reconcile when a new
  // week's own options differ from the last one's.
  const defaultSiteId = useMemo(() => {
    if (siteOptions.length === 0) return null;
    if (driver?.site_id && siteOptions.includes(driver.site_id)) return driver.site_id;
    return siteOptions[0];
  }, [siteOptions, driver]);

  const effectiveSiteId = selectedSiteId && siteOptions.includes(selectedSiteId) ? selectedSiteId : defaultSiteId;

  // One row per week, for every week -- a week with only one row passes
  // through untouched (the whole history, unaffected, for a driver who has
  // never had an overlap); a week with two is resolved to whichever site is
  // currently selected, falling back deterministically when that week isn't
  // the one the chips are even showing. This is deliberately not "filter
  // every row down to one site": that would also cut a driver's *older*
  // weeks at a site they've since permanently left out of their own year
  // and trend, which is a different driver than the one this screen exists
  // for.
  const resolvedWeeks = useMemo(() => {
    const out: PerformanceWeeklyDriver[] = [];
    for (const rows of weekGroups.values()) {
      if (rows.length === 1) {
        out.push(rows[0]);
        continue;
      }
      const match = rows.find((r) => r.site_id === effectiveSiteId);
      out.push(
        match ?? [...rows].sort((a, b) => (siteNames[a.site_id] ?? "").localeCompare(siteNames[b.site_id] ?? ""))[0]
      );
    }
    return out;
  }, [weekGroups, effectiveSiteId, siteNames]);

  const current = resolvedWeeks[0];
  const previous = resolvedWeeks[1];

  const thresholds = current?.thresholds_used ?? null;
  const tier = tierFor(current?.total_score ?? null, thresholds);
  const target = nextTarget(current?.total_score ?? null, thresholds);
  const bands = bandMarks(thresholds);
  const scoreChange = change(current?.total_score, previous?.total_score);

  // Rank and the trend line still speak for the recent run rather than for the
  // whole fetch: "average rank across 84 weeks" is a different claim from the
  // one this card has always made, and not one a driver asked for.
  const recent = useMemo(() => resolvedWeeks.slice(0, RANK_WINDOW), [resolvedWeeks]);

  const avgRank = useMemo(() => averageRank(recent.map((w) => w.weekly_rank)), [recent]);
  const rankedWeeks = recent.filter((w) => w.weekly_rank != null).length;
  const gained = rankGained(current?.weekly_rank, previous?.weekly_rank);
  const focus = focusArea(current, previous);

  // Oldest first, which is the direction a trend is read in.
  const trend = useMemo(
    () =>
      [...recent]
        .reverse()
        .filter((w) => w.total_score != null)
        .map((w) => ({ label: `W${w.week_number}`, score: Number(w.total_score) })),
    [recent]
  );

  // The year the latest row belongs to, rather than the calendar year -- a
  // driver opening this in January wants the year they have rows for, not an
  // empty card headed with today's date.
  const year = useMemo(() => (current ? tierTally(resolvedWeeks, current.year) : null), [resolvedWeeks, current]);

  const attainment = useMemo(() => {
    const out: Partial<Record<MetricKey, Attainment | null>> = {};
    if (current) {
      for (const spec of DRIVER_METRICS) {
        out[spec.key] = metricAttainment(spec.key, current);
      }
    }
    return out;
  }, [current]);

  if (loading) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-slate-50">
        <ActivityIndicator size="large" color="#f59e0b" />
      </SafeAreaView>
    );
  }

  if (loadError) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-slate-50 px-6">
        <Feather name="alert-triangle" size={22} color="#dc2626" />
        <Text className="mt-3 text-center text-sm font-semibold text-red-700">{loadError}</Text>
        <Pressable onPress={() => { setLoading(true); load(); }} className="mt-4 rounded-lg bg-slate-900 px-4 py-2">
          <Text className="text-sm font-semibold text-white">Retry</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-slate-50">
      <ScrollView
        contentContainerClassName="px-5 py-6"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
      >
        <Text className="text-2xl font-bold text-slate-900">My Performance</Text>
        {driver?.full_name ? <Text className="mb-4 text-sm text-slate-500">{driver.full_name}</Text> : <View className="mb-4" />}

        <EscalationsCard />

        {!current ? (
          <View className="mt-2 items-center rounded-xl border border-slate-200 bg-white py-12">
            <Text className="text-sm font-medium text-slate-500">No performance data yet.</Text>
            <Text className="mt-1 text-xs text-slate-400">Check back after your first scored week.</Text>
          </View>
        ) : (
          <>
            {/* Only ever appears for the rare week with a card at each site --
                every other week, this row simply isn't rendered. */}
            {siteOptions.length > 1 && (
              <View className="mb-3 flex-row gap-2">
                {siteOptions.map((siteId) => {
                  const selected = siteId === effectiveSiteId;
                  return (
                    <Pressable
                      key={siteId}
                      onPress={() => setSelectedSiteId(siteId)}
                      accessibilityRole="button"
                      accessibilityLabel={`Show ${siteNames[siteId] ?? "this site"}'s scorecard`}
                      className={`rounded-full border px-3 py-1.5 ${selected ? "border-slate-900 bg-slate-900" : "border-slate-200 bg-white"}`}
                    >
                      <Text className={`text-xs font-semibold ${selected ? "text-white" : "text-slate-600"}`}>
                        {siteNames[siteId] ?? "Unknown site"}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}

            {/* -------------------------------------------------------- */}
            {/* The week itself                                          */}
            {/* -------------------------------------------------------- */}
            <View className="mb-4 overflow-hidden rounded-2xl bg-slate-900 p-5">
              <Text className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Current week · W{current.week_number} {current.year}
              </Text>

              <View className="mt-2 flex-row items-end justify-between">
                <View>
                  <Text className="text-5xl font-bold text-white">
                    {current.total_score?.toFixed(1) ?? "--"}
                  </Text>
                  <Text className="mt-0.5 text-sm text-slate-400">Total score</Text>
                </View>

                <View className="items-end">
                  {tier && (
                    <View className={`rounded-full px-3 py-1 ${TIER_STYLE[tier].chip}`}>
                      <Text className={`text-sm font-bold ${TIER_STYLE[tier].text}`}>{TIER_LABEL[tier]}</Text>
                    </View>
                  )}
                  {scoreChange !== null && (
                    <Text className={`mt-2 text-base font-bold ${scoreChange >= 0 ? "text-green-400" : "text-red-400"}`}>
                      {scoreChange >= 0 ? "+" : ""}{scoreChange.toFixed(1)} vs last week
                    </Text>
                  )}
                </View>
              </View>

              {/* Bands are drawn only when the row recorded what they were.
                  Without them the bar would be a guess wearing a ruler. */}
              {current.total_score != null && thresholds && (
                <View className="mt-4 rounded-xl bg-white/10 p-3">
                  {target ? (
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                      <Text style={{ fontSize: 12, color: "#cbd5e1" }}>
                        Next: <Text style={{ fontWeight: "700", color: "#ffffff" }}>{TIER_LABEL[target.tier]}</Text>
                      </Text>
                      <Text style={{ fontSize: 12, color: "#cbd5e1" }}>
                        need <Text style={{ fontWeight: "700", color: "#fcd34d" }}>+{target.needed.toFixed(1)}</Text>
                      </Text>
                    </View>
                  ) : (
                    <Text style={{ fontSize: 12, fontWeight: "700", color: "#fcd34d", marginBottom: 8 }}>
                      Top tier reached
                    </Text>
                  )}

                  {/* Geometry in plain styles, not classes. Mixing className with
                      an inline style on one element drops the class-driven
                      sizing, which turned a 12px bar into a blue shape the
                      height of the phone -- overflow-hidden went with it, so
                      nothing clipped it either. */}
                  <View
                    style={{
                      height: BAR_HEIGHT,
                      width: "100%",
                      borderRadius: BAR_HEIGHT / 2,
                      backgroundColor: "rgba(255,255,255,0.2)",
                      overflow: "hidden",
                      position: "relative",
                    }}
                  >
                    <View
                      style={{
                        position: "absolute",
                        left: 0,
                        top: 0,
                        height: BAR_HEIGHT,
                        width: `${Math.min(100, Math.max(0, current.total_score))}%`,
                        borderRadius: BAR_HEIGHT / 2,
                        backgroundColor: tier ? TIER_STYLE[tier].bar : "#94a3b8",
                      }}
                    />
                    {bands.map((b) => (
                      <View
                        key={b.at}
                        style={{
                          position: "absolute",
                          top: 0,
                          left: `${b.at}%`,
                          height: BAR_HEIGHT,
                          width: 1,
                          backgroundColor: "rgba(255,255,255,0.55)",
                        }}
                      />
                    ))}
                  </View>

                  <View style={{ position: "relative", height: 16, marginTop: 6 }}>
                    {bands.map((b) => (
                      <Text
                        key={`l${b.at}`}
                        style={{
                          position: "absolute",
                          left: `${b.at}%`,
                          fontSize: 10,
                          color: "#94a3b8",
                          transform: [{ translateX: -8 }],
                        }}
                      >
                        {b.at}
                      </Text>
                    ))}
                  </View>
                </View>
              )}
            </View>

            {/* -------------------------------------------------------- */}
            {/* Rank                                                     */}
            {/* -------------------------------------------------------- */}
            <View className="mb-4 flex-row gap-3">
              <View className="flex-1 rounded-xl border border-slate-200 bg-white p-4">
                <Text className="text-xs text-slate-500">Rank this week</Text>
                {current.weekly_rank != null ? (
                  <>
                    <Text className="text-3xl font-bold text-slate-900">#{current.weekly_rank}</Text>
                    {gained != null && gained !== 0 ? (
                      <Text className={`mt-1 text-sm font-semibold ${gained > 0 ? "text-green-600" : "text-red-500"}`}>
                        {gained > 0 ? "▲" : "▼"} {Math.abs(gained)} vs last week
                      </Text>
                    ) : gained === 0 ? (
                      <Text className="mt-1 text-sm text-slate-400">No change</Text>
                    ) : (
                      <Text className="mt-1 text-xs text-slate-400">No previous week</Text>
                    )}
                    {previous?.weekly_rank != null && (
                      <Text className="mt-0.5 text-xs text-slate-400">Last week: #{previous.weekly_rank}</Text>
                    )}
                  </>
                ) : (
                  <Text className="text-3xl font-bold text-slate-300">--</Text>
                )}
              </View>

              <View className="flex-1 rounded-xl border border-slate-200 bg-white p-4">
                <Text className="text-xs text-slate-500">Average rank</Text>
                {avgRank != null ? (
                  <>
                    <Text className="text-3xl font-bold text-slate-900">#{avgRank.toFixed(1)}</Text>
                    <Text className="mt-1 text-xs text-slate-400">
                      across {rankedWeeks} week{rankedWeeks === 1 ? "" : "s"}
                    </Text>
                  </>
                ) : (
                  <Text className="text-3xl font-bold text-slate-300">--</Text>
                )}
              </View>
            </View>

            {/* -------------------------------------------------------- */}
            {/* What went backwards                                      */}
            {/* -------------------------------------------------------- */}
            {focus && (
              <View className="mb-4 flex-row gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
                <Feather name="alert-triangle" size={18} color="#d97706" />
                <View className="flex-1">
                  <Text className="text-sm font-semibold text-amber-900">Focus area this week</Text>
                  <Text className="mt-0.5 text-sm text-amber-800">
                    <Text className="font-bold">{focus.spec.label}</Text> moved back by{" "}
                    <Text className="font-bold">{focus.by}</Text> since last week.
                  </Text>
                </View>
              </View>
            )}

            {/* -------------------------------------------------------- */}
            {/* Bonus                                                    */}
            {/* -------------------------------------------------------- */}
            {(() => {
              // This scorecard week's bonus, this year's total since January,
              // and what Fantastic Plus every bonus week would have paid.
              const thisYear = new Date().getFullYear();
              const yearLines = (bonusLines ?? []).filter((l) => l.year === thisYear);
              if (yearLines.length === 0) return null;
              const weekLine = (bonusLines ?? []).find((l) => l.year === current.year && l.week === current.week_number && l.site_id === current.site_id);
              const earned = yearLines.reduce((sum, l) => sum + l.amount, 0);
              const couldHave = yearLines.reduce((sum, l) => sum + l.potential_amount, 0);
              return (
                <View className="mb-4 rounded-xl border border-slate-200 bg-white p-4">
                  <Text className="text-xs uppercase tracking-wider text-slate-500">Scorecard bonus</Text>
                  <View className="mt-2 flex-row justify-between">
                    <View className="flex-1">
                      <Text className="text-xs text-slate-500">Week {current.week_number}</Text>
                      <Text className={`text-2xl font-bold ${weekLine && weekLine.amount > 0 ? "text-green-600" : "text-slate-400"}`}>
                        £{(weekLine?.amount ?? 0).toFixed(2)}
                      </Text>
                    </View>
                    <View className="flex-1 items-end">
                      <Text className="text-xs text-slate-500">{thisYear} so far</Text>
                      <Text className="text-2xl font-bold text-green-600">£{earned.toFixed(2)}</Text>
                    </View>
                  </View>
                  {couldHave - earned >= 0.01 && (
                    <Text className="mt-3 text-xs text-slate-500">
                      Fantastic Plus every bonus week would have paid <Text className="font-bold text-slate-700">£{couldHave.toFixed(2)}</Text> this year.
                    </Text>
                  )}
                </View>
              );
            })()}

            {/* Only appears when this week's safety data actually came from
                Mentor -- never shown for a Netradyne/mixed/unknown week, and
                never a false zero when nothing was attributable. */}
            {current.performance_source === "mentor" && (
              <Pressable
                onPress={() => setMentorDetailOpen(true)}
                accessibilityRole="button"
                accessibilityLabel={`Mentor score, ${current.mentor_avg_fico ?? "not available"}`}
                className="mb-4 rounded-xl border border-indigo-200 bg-indigo-50 p-4 active:bg-indigo-100"
              >
                <Text className="text-xs font-semibold uppercase tracking-wider text-indigo-600">Mentor Score</Text>
                <Text className="mt-1 text-3xl font-bold text-indigo-900">{current.mentor_avg_fico ?? "--"}</Text>
                <Text className="mt-1 text-xs text-indigo-700">
                  Average of {current.mentor_days_scored ?? 0} day{current.mentor_days_scored === 1 ? "" : "s"} this week · tap for details
                </Text>
              </Pressable>
            )}

            {/* -------------------------------------------------------- */}
            {/* The numbers the score is made of                         */}
            {/* -------------------------------------------------------- */}
            <Text className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">Key metrics</Text>
            <Text className="mb-2 text-xs text-slate-400">
              Colour and figure are the share of each metric&apos;s points you earned that week.
            </Text>
            <View className="mb-4 flex-row flex-wrap justify-between">
              {DRIVER_METRICS.map((spec) => {
                const now = current[spec.key] as number | null;
                const before = previous?.[spec.key] as number | null | undefined;
                const moved = direction(now, before, spec.lowerIsBetter);
                const delta = change(now, before);
                const earned = attainment[spec.key] ?? null;

                return (
                  <Pressable
                    key={spec.key}
                    onPress={() => setOpenMetric(spec)}
                    accessibilityRole="button"
                    accessibilityLabel={
                      `${spec.label}, ${formatMetric(now, spec)}` +
                      (earned ? `, ${earned.percent}% of its points` : "")
                    }
                    className={`mb-2.5 rounded-xl border bg-white p-4 active:bg-slate-50 ${
                      earned ? ATTAINMENT_STYLE[earned.band].border : "border-slate-200"
                    }`}
                    style={{ width: "48.5%" }}
                  >
                    <Text className="text-xs leading-tight text-slate-500">{spec.label}</Text>
                    <Text className="mt-1 text-2xl font-bold text-slate-900">{formatMetric(now, spec)}</Text>

                    {earned && (
                      <View className="mt-1 flex-row items-center gap-1.5">
                        <View className={`h-2 w-2 rounded-full ${ATTAINMENT_STYLE[earned.band].dot}`} />
                        <Text className={`text-xs font-semibold ${ATTAINMENT_STYLE[earned.band].text}`}>
                          {earned.percent}% of its points
                        </Text>
                      </View>
                    )}

                    {before != null && (
                      <Text className="mt-0.5 text-xs text-slate-400">Last week: {formatMetric(before, spec)}</Text>
                    )}

                    <MovementLine moved={moved} delta={delta} />
                  </Pressable>
                );
              })}
            </View>

            {/* -------------------------------------------------------- */}
            {/* Trend                                                    */}
            {/* -------------------------------------------------------- */}
            {trend.length > 1 && (
              <View className="mb-4 rounded-xl border border-slate-200 bg-white p-4">
                <Text className="mb-2 text-sm font-semibold text-slate-700">Score trend</Text>
                <ScoreTrend points={trend} bands={bands} />
              </View>
            )}

            {/* -------------------------------------------------------- */}
            {/* The year, tier by tier                                    */}
            {/* -------------------------------------------------------- */}
            {/* This replaced a week-by-week table. Twelve rows of rank and
                score answered "what happened in week 31", which is a question
                about one week rather than about a year. How many weeks were
                Fantastic is the shape of the year, and the trend above still
                carries the recent run week by week. */}
            {year && (
              <View className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <View className="flex-row items-baseline justify-between border-b border-slate-100 px-4 py-3">
                  <Text className="text-sm font-semibold text-slate-700">Your {current.year}</Text>
                  <Text className="text-xs text-slate-400">
                    {year.scored} scored week{year.scored === 1 ? "" : "s"}
                  </Text>
                </View>

                {year.scored === 0 ? (
                  <Text className="px-4 py-6 text-center text-sm text-slate-400">
                    No scored weeks in {current.year} yet.
                  </Text>
                ) : (
                  <View className="gap-3 px-4 py-4">
                    {year.counts.map(({ tier: rowTier, weeks: count }) => (
                      <View key={rowTier} className="flex-row items-center gap-3">
                        <View className="w-[76px]">
                          <View className={`self-start rounded-full px-2 py-0.5 ${TIER_STYLE[rowTier].chip}`}>
                            <Text className={`text-[10px] font-bold ${TIER_STYLE[rowTier].text}`}>
                              {TIER_LABEL[rowTier]}
                            </Text>
                          </View>
                        </View>

                        {/* Bar geometry in plain styles rather than classes,
                            for the same reason as the tier bar above. */}
                        <View
                          style={{
                            flex: 1,
                            height: 10,
                            borderRadius: 5,
                            backgroundColor: "#f1f5f9",
                            overflow: "hidden",
                          }}
                        >
                          <View
                            style={{
                              height: 10,
                              borderRadius: 5,
                              width: `${(count / year.scored) * 100}%`,
                              backgroundColor: TIER_STYLE[rowTier].bar,
                            }}
                          />
                        </View>

                        <Text
                          className={`w-7 text-right text-base font-bold ${
                            count > 0 ? "text-slate-900" : "text-slate-300"
                          }`}
                        >
                          {count}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            )}
          </>
        )}
      </ScrollView>

      <MetricDetail
        spec={openMetric}
        week={current}
        previous={previous}
        earned={openMetric ? (attainment[openMetric.key] ?? null) : null}
        onClose={() => setOpenMetric(null)}
      />

      <MentorDetail open={mentorDetailOpen} week={current} onClose={() => setMentorDetailOpen(false)} />
    </SafeAreaView>
  );
}

function MovementLine({ moved, delta }: { moved: Direction; delta: number | null }) {
  if (moved === "unknown") {
    return <Text className="mt-2 text-xs text-slate-300">No previous week</Text>;
  }
  if (moved === "flat") {
    return <Text className="mt-2 text-xs font-medium text-slate-400">No change</Text>;
  }

  const improving = moved === "improved";
  return (
    <Text className={`mt-2 text-xs font-semibold ${improving ? "text-green-600" : "text-red-500"}`}>
      {improving ? "▲" : "▼"} {delta != null ? Math.abs(delta) : ""} {improving ? "better" : "worse"}
    </Text>
  );
}

const shortDay = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

/**
 * The driver's own failures behind the tile that week, as a summary: a count
 * per reason, and what to work on. No tracking numbers or customer details --
 * the point is what to improve, not a list to argue over.
 */
function WhatHappened({ breakdown }: { breakdown: MetricBreakdown | null }) {
  const router = useRouter();
  if (!breakdown) {
    return (
      <View className="mt-4 flex-row items-center gap-2">
        <ActivityIndicator size="small" color="#64748b" />
        <Text className="text-xs text-slate-500">Checking your Daily Reports…</Text>
      </View>
    );
  }
  if (breakdown.status !== "ready") return null;

  const hasEscalations = (breakdown.escalations?.length ?? 0) > 0;
  // total from the portal; older portal responses only had the list.
  const total = breakdown.total ?? (breakdown as { incidents?: unknown[] }).incidents?.length ?? 0;
  if (breakdown.reportMissing && total === 0) {
    return (
      <View className="mt-4 rounded-xl border border-slate-200 p-4">
        <Text className="text-base font-bold text-slate-900">What happened that week</Text>
        <Text className="mt-1 text-sm text-slate-600">The details for this week aren&apos;t in yet -- check back in a day or two.</Text>
      </View>
    );
  }
  return (
    <View className="mt-4 rounded-xl border border-slate-200 p-4">
      <Text className="text-base font-bold text-slate-900">What happened that week</Text>
      {breakdown.occurredWeek != null && total > 0 && (
        <Text className="mt-1 text-xs text-slate-500">
          Amazon reports these about four weeks late -- they happened in week {breakdown.occurredWeek}.
        </Text>
      )}
      {breakdown.keyAreas && breakdown.keyAreas.length > 0 && (
        <View className="mt-2 gap-2">
          <View className="rounded-lg border-2 border-blue-200 bg-blue-50 p-3">
            <Text className="text-xs font-semibold uppercase text-blue-700">Key area to work on</Text>
            <Text className="mt-0.5 text-base font-bold text-slate-900">{breakdown.keyAreas[0].title}</Text>
            {breakdown.keyAreas[0].advice ? <Text className="mt-1 text-sm text-slate-800">{breakdown.keyAreas[0].advice}</Text> : null}
          </View>
          {breakdown.keyAreas.slice(1).map((k) => (
            <View key={k.key} className="rounded-lg bg-slate-50 p-3">
              <Text className="text-sm font-semibold text-slate-900">{k.title}</Text>
              {k.advice ? <Text className="mt-0.5 text-xs text-slate-600">{k.advice}</Text> : null}
            </View>
          ))}
        </View>
      )}
      {/* DSC: each concession by day and in full (the user, 28 Dec 2026). */}
      {breakdown.byDay && breakdown.byDay.length > 0 && (
        <View className="mt-3">
          <Text className="text-sm font-semibold text-slate-900">By day</Text>
          <View className="mt-1.5 flex-row flex-wrap gap-1.5">
            {breakdown.byDay.map((d) => (
              <View key={d.date} className="rounded-full border border-slate-200 px-2.5 py-1">
                <Text className="text-xs text-slate-700">
                  {shortDay(d.date)}: <Text className="font-bold text-slate-900">{d.count}</Text>
                </Text>
              </View>
            ))}
          </View>
        </View>
      )}
      {breakdown.details && breakdown.details.length > 0 && (
        <View className="mt-3">
          <Text className="text-sm font-semibold text-slate-900">Details</Text>
          <View className="mt-1.5 overflow-hidden rounded-lg border border-slate-200">
            {breakdown.details.map((d, i) => (
              <View key={`${d.date}-${d.trackingId}-${i}`} className={`px-3 py-2 ${i > 0 ? "border-t border-slate-200" : ""}`}>
                <View className="flex-row justify-between">
                  <Text className="text-xs text-slate-500">{shortDay(d.date)}</Text>
                  <Text className="text-xs text-slate-400">{d.trackingId}</Text>
                </View>
                <Text className="mt-0.5 text-sm text-slate-800">{d.reason}</Text>
              </View>
            ))}
          </View>
        </View>
      )}
      {/* CE: what the customer said, and the appeal (the user, 28 Dec 2026) -- not Amazon's category line. */}
      {hasEscalations && (
        <View className="mt-2 gap-2">
          {breakdown.escalations!.map((e, i) => (
            <Pressable
              key={`${e.trackingId}-${i}`}
              disabled={e.appeal !== "your_side"}
              onPress={() => router.push("/escalations")}
              className="rounded-lg border border-slate-200 p-3"
            >
              <View className="flex-row justify-between">
                <Text className="text-xs text-slate-500">{e.date ? shortDay(e.date) : (e.when ?? "")}</Text>
                <Text className="text-xs text-slate-400">{e.trackingId}</Text>
              </View>
              <Text className="mt-1 text-sm text-slate-800">{e.complaint ?? e.category}</Text>
              {e.appealLabel ? (
                <Text
                  className={`mt-2 text-sm font-semibold ${
                    e.appeal === "successful"
                      ? "text-green-700"
                      : e.appeal === "unsuccessful"
                        ? "text-red-600"
                        : e.appeal === "pending" || e.appeal === "your_side"
                          ? "text-amber-700"
                          : "text-slate-600"
                  }`}
                >
                  {e.appealLabel}
                </Text>
              ) : null}
              {e.outcome ? <Text className="mt-1 text-xs leading-4 text-slate-600">Amazon: {e.outcome}</Text> : null}
            </Pressable>
          ))}
        </View>
      )}
      {breakdown.official && (
        <View className="mt-2 rounded-lg bg-slate-50 p-3">
          <Text className="text-sm text-slate-700">
            Amazon accepted <Text className="font-bold">{breakdown.official.success}</Text> of {breakdown.official.opportunities} photos.
          </Text>
          {breakdown.official.fails.map((f) => (
            <View key={f.label} className="mt-1 flex-row justify-between">
              <Text className="text-sm text-slate-700">{f.label}</Text>
              <Text className="text-sm font-bold text-slate-900">{f.count}</Text>
            </View>
          ))}
        </View>
      )}
      {total === 0 ? (
        <Text className="mt-1 text-sm text-slate-600">
          {breakdown.noDetail ? "No deep-dive data available for this week." : "Nothing to work on here this week. 👏"}
        </Text>
      ) : hasEscalations ? null : (
        <>
          <View className="mt-2 gap-1">
            {breakdown.byReason.map((r) => (
              <View key={r.reason} className="flex-row items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
                <Text className="flex-1 text-sm text-slate-800">{r.reason}</Text>
                <Text className="ml-3 text-sm font-bold text-slate-900">{r.count}</Text>
              </View>
            ))}
          </View>
        </>
      )}
      {breakdown.daysWithoutReport.length > 0 && (
        <Text className="mt-2 text-xs text-slate-400">
          No Daily Report for {breakdown.daysWithoutReport.map(shortDay).join(", ")}, so those days aren&apos;t shown.
        </Text>
      )}
    </View>
  );
}

/**
 * What one metric is, in the only terms this app can honestly offer: the
 * driver's own number, last week's, and what the metric was worth in the score
 * for that week.
 *
 * There is deliberately no coaching copy written into this app. How to improve
 * a metric is the office's to say, so the tips below come from the documents the
 * office uploaded to its knowledge base (via the portal), and the section is
 * simply absent when nothing has been uploaded about that metric -- a
 * plausible-sounding tip made up by software is worse than none at all.
 */
function MetricDetail({
  spec,
  week,
  previous,
  earned,
  onClose,
}: {
  spec: MetricSpec | null;
  week: PerformanceWeeklyDriver | undefined;
  previous: PerformanceWeeklyDriver | undefined;
  earned: Attainment | null;
  onClose: () => void;
}) {
  const [coaching, setCoaching] = useState<PerformanceCoaching | null>(null);
  const [coachingLoading, setCoachingLoading] = useState(false);
  const metricKey = spec?.key;
  const hasBreakdown = metricKey != null && (BREAKDOWN_METRIC_KEYS as readonly string[]).includes(metricKey);
  // Kept with the metric and week it belongs to, so switching tiles shows the
  // loading state rather than the last tile's failures.
  const breakdownKey = week && metricKey ? `${metricKey}|${week.site_id}|${week.year}|${week.week_number}` : null;
  const [loaded, setLoaded] = useState<{ key: string; value: MetricBreakdown } | null>(null);
  const breakdown = loaded && loaded.key === breakdownKey ? loaded.value : null;

  // What actually happened that week -- the driver's own failures from the
  // Amazon Daily Reports. Stored fact, read from the portal; nothing invented.
  useEffect(() => {
    if (!metricKey || !week || !hasBreakdown || !breakdownKey) return;
    let live = true;
    metricBreakdown(metricKey, week.site_id, week.year, week.week_number).then((result) => {
      if (live) setLoaded({ key: breakdownKey, value: result.ok ? result.value : { status: "error" } });
    });
    return () => {
      live = false;
    };
  }, [metricKey, week, hasBreakdown, breakdownKey]);

  useEffect(() => {
    if (!metricKey || !week) return;
    let live = true;
    setCoaching(null);
    setCoachingLoading(true);
    // Always a plain read -- the model was already asked, on a schedule,
    // long before this sheet opened. Nothing here waits on AI.
    performanceCoaching(metricKey, week.site_id, week.year, week.week_number).then((result) => {
      if (!live) return;
      setCoaching(result.ok ? result.value : { status: "pending" });
      setCoachingLoading(false);
    });
    return () => {
      live = false;
    };
  }, [metricKey, week]);

  if (!spec || !week) return null;

  const now = week[spec.key] as number | null;
  const before = previous?.[spec.key] as number | null | undefined;
  const weight = weightOf(week.weights_used, spec.key);
  const moved = direction(now, before, spec.lowerIsBetter);
  const delta = change(now, before);

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View className="flex-1 justify-end bg-black/40">
        {/* The backdrop is its own layer behind the sheet, not a frame round it: a
            Pressable round the ScrollView took the touch first on Android and
            most swipes never scrolled (the user, 28 Dec 2026). */}
        <Pressable className="absolute inset-0" onPress={onClose} accessibilityLabel="Close" />
        {/* Height-capped and scrolling: with the breakdown and five coaching
            tips the sheet is taller than a phone, and without this its top
            went off the screen with no way back to it (the user, 28 Dec 2026). */}
        <View className="max-h-[92%] rounded-t-2xl bg-white pb-8 pt-5">
          <View className="mb-4 h-1 w-10 self-center rounded-full bg-slate-200" />
          <ScrollView className="px-6" showsVerticalScrollIndicator>

          <Text className="text-lg font-bold text-slate-900">{spec.label}</Text>
          <Text className="mt-0.5 text-xs text-slate-500">
            Week {week.week_number}, {week.year}
            {spec.lowerIsBetter ? " · lower is better" : ""}
          </Text>

          <View className="mt-4 flex-row gap-3">
            <View className="flex-1 rounded-xl border border-slate-200 p-4">
              <Text className="text-xs text-slate-500">This week</Text>
              <Text className="mt-1 text-2xl font-bold text-slate-900">{formatMetric(now, spec)}</Text>
            </View>
            <View className="flex-1 rounded-xl border border-slate-200 p-4">
              <Text className="text-xs text-slate-500">Last week</Text>
              <Text className="mt-1 text-2xl font-bold text-slate-400">{formatMetric(before, spec)}</Text>
            </View>
          </View>

          {moved !== "unknown" && moved !== "flat" && (
            <Text className={`mt-3 text-sm font-semibold ${moved === "improved" ? "text-green-600" : "text-red-500"}`}>
              {moved === "improved" ? "▲" : "▼"} {delta != null ? Math.abs(delta) : ""}{" "}
              {moved === "improved" ? "better than last week" : "worse than last week"}
            </Text>
          )}

          {weight != null && (
            <View className="mt-4 rounded-xl bg-slate-50 p-4">
              <Text className="text-sm text-slate-700">
                This metric was worth <Text className="font-bold">{weight} points</Text> of your score that week.
              </Text>
              {earned && weight > 0 && (
                <Text className="mt-1 text-sm text-slate-700">
                  You earned{" "}
                  <Text className={`font-bold ${ATTAINMENT_STYLE[earned.band].text}`}>{earned.percent}%</Text> of
                  them, which is {((earned.percent / 100) * weight).toFixed(1)} points.
                </Text>
              )}
              {weight === 0 && (
                <Text className="mt-1 text-xs text-slate-500">
                  It is recorded but carries no points, so it does not move your total.
                </Text>
              )}
            </View>
          )}

          {hasBreakdown && <WhatHappened breakdown={breakdown} />}

          {coachingLoading && (
            <View className="mt-4 flex-row items-center gap-2">
              <ActivityIndicator size="small" color="#64748b" />
              <Text className="text-xs text-slate-500">Loading coaching…</Text>
            </View>
          )}

          {!coachingLoading && coaching?.status === "ready" && coaching.state === "improve" && (
            <View className="mt-4">
              <Text className="text-base font-bold text-slate-900">Let&apos;s improve this 💪</Text>
              {coaching.explanation && (
                <Text className="mt-1 text-sm leading-5 text-slate-600">{coaching.explanation}</Text>
              )}
              <View className="mt-3 gap-2">
                {coaching.tips.map((tip, index) => (
                  <StaggeredTipCard key={`${index}-${tip.title}`} tip={tip} index={index} />
                ))}
              </View>
              {coaching.sources.length > 0 && (
                <Text className="mt-3 text-xs text-slate-500">
                  From {[...new Set(coaching.sources.map((s) => s.document))].join(", ")}
                </Text>
              )}
            </View>
          )}

          {!coachingLoading && coaching?.status === "ready" && coaching.state === "max" && (
            <CelebrationCard metricLabel={spec.label} />
          )}

          {!coachingLoading && coaching?.status === "ready" && coaching.state === "not_scored" && (
            <View className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <Text className="text-sm font-semibold text-slate-700">Not scored this week</Text>
            </View>
          )}

          {/* A brand-new week the schedule hasn't reached yet, most likely --
              never shown as if there is simply nothing to say, and never
              filled with guessed-at tips either. */}
          {!coachingLoading && coaching && (coaching.status === "pending" || coaching.status === "failed") && (
            <View className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <Text className="text-xs text-slate-500">Coaching for this week is being prepared. Check back soon.</Text>
            </View>
          )}

          <View className="h-2" />
          </ScrollView>
          <Pressable onPress={onClose} className="mx-6 mt-3 items-center rounded-xl bg-slate-900 py-3">
            <Text className="text-sm font-semibold text-white">Close</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

/**
 * The daily breakdown behind a Mentor score -- plain stored fact, fetched
 * on open rather than carried in `current` (the week row only has the
 * average), no AI involved anywhere in this one.
 */
function MentorDetail({ open, week, onClose }: { open: boolean; week: PerformanceWeeklyDriver | undefined; onClose: () => void }) {
  const [result, setResult] = useState<MentorScore | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !week) return;
    let live = true;
    // Reset-then-fetch on open, same shape as MetricDetail's own coaching
    // effect just above -- a standard fetch-on-dependency-change effect, not
    // the derived-state pattern this rule exists to catch.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setResult(null);
    setLoading(true);
    mentorScore(week.site_id, week.year, week.week_number).then((res) => {
      if (!live) return;
      setResult(res.ok ? res.value : { status: "none" });
      setLoading(false);
    });
    return () => {
      live = false;
    };
  }, [open, week]);

  if (!week) return null;

  const days: MentorDay[] = result?.status === "ready" ? result.days : [];

  return (
    <Modal visible={open} animationType="slide" transparent onRequestClose={onClose}>
      <View className="flex-1 justify-end bg-black/40">
        {/* The backdrop is its own layer behind the sheet, not a frame round it: a
            Pressable round the ScrollView took the touch first on Android and
            most swipes never scrolled (the user, 28 Dec 2026). */}
        <Pressable className="absolute inset-0" onPress={onClose} accessibilityLabel="Close" />
        <View className="max-h-[80%] rounded-t-3xl bg-white p-5">
          <View className="mb-3 flex-row items-center justify-between">
            <Text className="text-lg font-bold text-slate-900">Mentor Score</Text>
          </View>

          {loading ? (
            <View className="items-center py-10">
              <ActivityIndicator color="#4f46e5" />
            </View>
          ) : (
            <ScrollView showsVerticalScrollIndicator={false}>
              <View className="rounded-xl border border-indigo-100 bg-indigo-50 p-4">
                <Text className="text-3xl font-bold text-indigo-900">{result?.status === "ready" ? (result.avgFico ?? "--") : "--"}</Text>
                <Text className="mt-1 text-xs text-indigo-700">
                  Average of {result?.status === "ready" ? (result.daysScored ?? 0) : 0} day
                  {result?.status === "ready" && result.daysScored === 1 ? "" : "s"} this week
                </Text>
              </View>

              {days.length > 0 && (
                <View className="mt-3 gap-2">
                  {days.map((d) => (
                    <View key={d.date} className="rounded-xl border border-slate-200 bg-white p-3">
                      <View className="flex-row items-center justify-between">
                        <Text className="text-sm font-semibold text-slate-700">{d.date}</Text>
                        <Text className="text-lg font-bold text-slate-900">{d.fico_score ?? "--"}</Text>
                      </View>
                      <Text className="mt-1 text-xs text-slate-500">
                        {d.hard_acceleration ?? 0} hard acceleration · {d.hard_braking ?? 0} hard braking · {d.hard_cornering ?? 0} hard cornering
                      </Text>
                      <Text className="mt-0.5 text-xs text-slate-500">
                        {d.distraction ?? 0} distraction · {d.phone_calls ?? 0} phone calls · {d.phone_manipulations ?? 0} phone manipulations · {d.speeding ?? 0} speeding
                      </Text>
                    </View>
                  ))}
                </View>
              )}
            </ScrollView>
          )}

          <Pressable onPress={onClose} className="mt-5 items-center rounded-xl bg-slate-900 py-3">
            <Text className="text-sm font-semibold text-white">Close</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

/**
 * One coaching tip, entering a beat after the one before it rather than all
 * at once -- a small thing, but a wall of advice landing in a single frame
 * reads as a block of text no matter how it's styled, and reading it one
 * card at a time is the point of cards at all.
 */
function StaggeredTipCard({ tip, index }: { tip: CoachingTip; index: number }) {
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.timing(progress, {
      toValue: 1,
      duration: 280,
      delay: index * 90,
      useNativeDriver: true,
    }).start();
  }, [progress, index]);

  return (
    <Animated.View
      style={{
        opacity: progress,
        transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
      }}
      className="rounded-xl border border-blue-100 bg-blue-50 p-4"
    >
      <View className="flex-row items-center gap-2">
        <View className="h-6 w-6 items-center justify-center rounded-full bg-blue-600">
          <Text className="text-xs font-bold text-white">{index + 1}</Text>
        </View>
        <Text className="flex-1 text-sm font-bold text-blue-900">{tip.title}</Text>
      </View>
      <Text className="mt-1.5 text-sm leading-5 text-slate-700">{tip.explanation}</Text>
      <View className="mt-2 flex-row items-start gap-1.5">
        <Feather name="arrow-right" size={13} color="#1d4ed8" style={{ marginTop: 2 }} />
        <Text className="flex-1 text-sm font-semibold text-blue-800">{tip.action}</Text>
      </View>
    </Animated.View>
  );
}

/** A metric with nothing left to improve -- shown instead of tips, never alongside them. */
function CelebrationCard({ metricLabel }: { metricLabel: string }) {
  const [scale] = useState(() => new Animated.Value(0.6));

  useEffect(() => {
    Animated.spring(scale, { toValue: 1, useNativeDriver: true, friction: 5 }).start();
  }, [scale]);

  return (
    <Animated.View style={{ transform: [{ scale }] }} className="mt-4 items-center rounded-xl border border-emerald-100 bg-emerald-50 p-5">
      <Text className="text-2xl">🎉</Text>
      <Text className="mt-1 text-base font-bold text-emerald-900">Brilliant work!</Text>
      <Text className="mt-1 text-center text-sm leading-5 text-emerald-800">
        You achieved maximum points for {metricLabel} this week. Keep doing exactly what you&apos;re doing!
      </Text>
    </Animated.View>
  );
}
