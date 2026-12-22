import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, RefreshControl, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "@/components/keyboard-aware-scroll-view";
import { SafeAreaView } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { functionErrorMessage } from "@/lib/function-error";
import { supabase } from "@/lib/supabase";
import { useMarkReadOnFocus } from "@/lib/notifications";
import { dateWindow, formatDayLabel, todayISODate } from "@/lib/dates";
import { portalGet, portalPost } from "@/lib/portal-api";
import { canRequestChange, changeCutoffLabel } from "@/lib/changeWindow";
import HolidayRequestSection, { type HolidayRequest } from "@/components/holiday-request";
import type { AvailabilityStatusResponse, AvailabilitySubmitResponse, AvailabilitySubmission, SubmissionInput } from "@/types/availability";

// A change to a submitted day (22 Dec 2026): asked for here, decided by the
// site's admin on the Rota (portal /api/driver/availability-change).
type ChangeRequest = {
  id: string;
  date: string;
  from_status: "in" | "off";
  to_status: "in" | "off";
  status: "pending" | "approved" | "rejected" | "withdrawn" | "expired";
  decision_note: string | null;
};
const word = (s: string) => (s === "off" ? "OFF" : "IN");

export default function AvailabilityScreen() {
  useMarkReadOnFocus("availability_request");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [dates, setDates] = useState<string[]>([]);
  const [daysOffAvailableMap, setDaysOffAvailableMap] = useState<Record<string, number>>({});
  const [mySubmissions, setMySubmissions] = useState<AvailabilitySubmission[]>([]);
  const [pending, setPending] = useState<Record<string, "in" | "off">>({});
  const [submitting, setSubmitting] = useState(false);
  const [changes, setChanges] = useState<ChangeRequest[]>([]);
  const [changeBusy, setChangeBusy] = useState<string | null>(null);
  const [holidays, setHolidays] = useState<HolidayRequest[]>([]);

  const loadHolidays = useCallback(async () => {
    const result = await portalGet<{ requests: HolidayRequest[] }>("/api/driver/holiday-requests");
    if (result.ok) setHolidays(result.value.requests ?? []);
  }, []);

  // A day inside a booked holiday: shown as "On holiday", with no change button.
  const onHoliday = (date: string) =>
    holidays.some((h) => h.status === "approved" && date >= (h.approved_start ?? h.start_date) && date <= (h.approved_end ?? h.end_date));

  const loadChanges = useCallback(async () => {
    const result = await portalGet<{ requests: ChangeRequest[] }>("/api/driver/availability-change");
    if (result.ok) setChanges(result.value.requests ?? []);
  }, []);

  function askChange(date: string, to: "in" | "off") {
    const { weekday, dayMonth } = formatDayLabel(date);
    Alert.alert("Request a change", `Ask your manager to make you ${word(to)} on ${weekday} ${dayMonth}?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Send request",
        onPress: async () => {
          setChangeBusy(date);
          setError(null);
          const result = await portalPost<{ request: ChangeRequest }>("/api/driver/availability-change", { date });
          setChangeBusy(null);
          if (!result.ok) setError(result.error);
          await loadChanges();
        },
      },
    ]);
  }

  async function withdrawChange(id: string, date: string) {
    setChangeBusy(date);
    const result = await portalPost("/api/driver/availability-change", { action: "withdraw", id });
    setChangeBusy(null);
    if (!result.ok) setError(result.error);
    await loadChanges();
  }

  /** A submitted day: its answer, and asking for / the state of a change. */
  function submittedLine(date: string, submitted: "in" | "off") {
    const mine = changes.filter((c) => c.date === date);
    const waiting = mine.find((c) => c.status === "pending");
    const lastDecided = mine.find((c) => c.status === "approved" || c.status === "rejected");
    const to = submitted === "in" ? "off" : "in";
    if (onHoliday(date)) {
      return (
        <View className="flex-row items-center gap-1.5">
          <Feather name="sun" size={12} color="#0284c7" />
          <Text className="text-xs font-semibold text-sky-700">On holiday -- booked by your manager.</Text>
        </View>
      );
    }
    return (
      <View className="gap-1.5">
        <View className="flex-row items-center gap-1.5">
          <Feather name="lock" size={12} color="#64748b" />
          <Text className="text-xs text-slate-500">Submitted: {word(submitted)}</Text>
        </View>
        {waiting ? (
          <View className="flex-row items-center justify-between rounded-lg bg-amber-50 px-3 py-2">
            <Text className="flex-1 text-xs text-amber-900">Change to {word(waiting.to_status)} requested -- waiting for your manager.</Text>
            <Pressable onPress={() => withdrawChange(waiting.id, date)} disabled={changeBusy === date}>
              <Text className="text-xs font-semibold text-amber-900 underline">Withdraw</Text>
            </Pressable>
          </View>
        ) : canRequestChange(date) ? (
          <Pressable onPress={() => askChange(date, to)} disabled={changeBusy === date} className="self-start rounded-lg border border-slate-300 px-3 py-1.5">
            <Text className="text-xs font-semibold text-slate-800">{changeBusy === date ? "Sending..." : `Request change to ${word(to)}`}</Text>
          </Pressable>
        ) : (
          <Text className="text-xs text-slate-400">Changes for this day closed {changeCutoffLabel(date)} (18 hours before the route). Call your manager.</Text>
        )}
        {lastDecided && !waiting ? (
          <Text className={`text-xs ${lastDecided.status === "approved" ? "text-green-700" : "text-red-600"}`}>
            Your request to be {word(lastDecided.to_status)} was {lastDecided.status === "approved" ? "accepted" : "not accepted"}
            {lastDecided.decision_note ? `: "${lastDecided.decision_note}"` : "."}
          </Text>
        ) : null}
      </View>
    );
  }

  const load = useCallback(async () => {
    setLoadError(null);
    const { data, error: invokeError } = await supabase.functions.invoke<AvailabilityStatusResponse>("availability-status");

    if (invokeError) {
      setLoadError("Couldn't load your availability request. Check your connection and try again.");
      setLoading(false);
      setRefreshing(false);
      return;
    }

    const result = data?.data;
    if (!result?.activeRequest) {
      setRequestId(null);
      setDates([]);
      setLoading(false);
      setRefreshing(false);
      return;
    }

    const from = result.activeRequest.date_from;
    const to = result.activeRequest.date_to;
    const length = Math.round((new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / 86400000) + 1;

    setRequestId(result.activeRequest.id);
    setDates(dateWindow(from, length));
    setDaysOffAvailableMap(result.daysOffAvailableMap);
    setMySubmissions(result.mySubmissions);
    setPending({});
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    async function run() {
      await Promise.all([load(), loadChanges(), loadHolidays()]);
    }
    run();
  }, [load, loadChanges, loadHolidays]);

  // Days already submitted from today on that aren't in the open request --
  // still shown, so a change can be asked for after the request has closed.
  const today = todayISODate();
  const otherSubmitted = mySubmissions.filter((s) => s.date >= today && !dates.includes(s.date)).sort((a, b) => a.date.localeCompare(b.date));

  function submittedStatusFor(date: string) {
    return mySubmissions.find((s) => s.date === date)?.status ?? null;
  }

  async function handleSubmit() {
    if (!requestId) return;
    const submissions: SubmissionInput[] = Object.entries(pending).map(([date, status]) => ({ date, status }));
    if (submissions.length === 0) return;

    setSubmitting(true);
    setError(null);

    const { data, error: invokeError } = await supabase.functions.invoke<AvailabilitySubmitResponse>("availability-submit", {
      body: { requestId, submissions },
    });

    setSubmitting(false);

    if (invokeError) {
      // What the function actually said -- it turns down a date with a reason
      // ("capacity filled", "that request has closed") and the driver needs
      // that reason, not the client library's sentence about status codes.
      setError(await functionErrorMessage(invokeError, "Your availability could not be sent. Try again."));
      return;
    }

    const rejected = data?.results.filter((r) => r.status === "rejected") ?? [];
    if (rejected.length > 0) {
      setError(`${rejected.length} date(s) could no longer be accepted -- capacity filled. Refreshing...`);
    }

    await load();
  }

  if (loading) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-slate-50">
        <ActivityIndicator size="large" color="#f59e0b" />
      </SafeAreaView>
    );
  }

  const allSubmitted = requestId !== null && dates.length > 0 && dates.every((d) => !!submittedStatusFor(d));
  const anyPending = Object.keys(pending).length > 0;

  return (
    <SafeAreaView className="flex-1 bg-slate-50">
      {/* Keeps the holiday note box above the keyboard (22 Dec 2026). */}
      <KeyboardAwareScrollView
        contentContainerClassName="px-6 py-6"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); loadChanges(); loadHolidays(); }} />}
      >
        <Text className="mb-1 text-2xl font-bold text-slate-900">Availability</Text>

        {error && (
          <View className="mb-4 rounded-lg bg-red-50 px-4 py-3">
            <Text className="text-sm text-red-700">{error}</Text>
          </View>
        )}

        {loadError ? (
          <View className="mt-6 items-center rounded-xl border border-red-200 bg-red-50 py-10 px-6">
            <Feather name="alert-triangle" size={22} color="#dc2626" />
            <Text className="mt-3 text-center text-sm font-semibold text-red-700">{loadError}</Text>
            <Pressable onPress={() => load()} className="mt-4 rounded-lg bg-slate-900 px-4 py-2">
              <Text className="text-sm font-semibold text-white">Retry</Text>
            </Pressable>
          </View>
        ) : !requestId ? (
          <View className="mt-6 items-center rounded-xl border border-slate-200 bg-white py-10">
            <View className="mb-3 h-12 w-12 items-center justify-center rounded-full bg-slate-100">
              <Feather name="check-circle" size={22} color="#94a3b8" />
            </View>
            <Text className="text-sm font-semibold text-slate-700">No active availability request</Text>
            <Text className="mt-1 text-xs text-slate-400">Your admin hasn&apos;t opened a new request yet.</Text>
          </View>
        ) : null}

        {!loadError && otherSubmitted.length > 0 ? (
          <View className="mt-4">
            <Text className="mb-2 text-sm font-semibold text-slate-700">Your submitted days</Text>
            {otherSubmitted.map((s) => {
              const { weekday, dayMonth } = formatDayLabel(s.date);
              return (
                <View key={s.date} className="mb-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <Text className="mb-2 font-semibold text-slate-800">
                    {weekday} {dayMonth}
                  </Text>
                  {submittedLine(s.date, s.status as "in" | "off")}
                </View>
              );
            })}
          </View>
        ) : null}

        {loadError || !requestId ? null : (
          <>
            <Text className="mb-1 text-xs text-slate-400">Once sent, a day can only be changed by asking your manager -- up to 18 hours before the route.</Text>
            <Text className="mb-4 text-slate-500">Tell us which days you&apos;re IN or OFF for this period.</Text>

            {dates.map((date) => {
              const submitted = submittedStatusFor(date);
              const choice = pending[date];
              const remaining = daysOffAvailableMap[date] ?? 0;
              const offLimitReached = remaining <= 0;
              const { weekday, dayMonth } = formatDayLabel(date);
              const isLocked = !!submitted;

              return (
                <View key={date} className={`mb-3 rounded-lg border p-4 ${isLocked ? "border-slate-200 bg-slate-50" : "border-slate-100 bg-white"}`}>
                  <View className="mb-2 flex-row items-center justify-between">
                    <Text className="font-semibold text-slate-800">
                      {weekday} {dayMonth}
                    </Text>
                    {!isLocked && (
                      <Text className={`text-xs font-bold ${offLimitReached ? "text-red-600" : "text-slate-700"}`}>
                        Days Off Available: {remaining}
                      </Text>
                    )}
                  </View>

                  {isLocked ? (
                    submittedLine(date, submitted as "in" | "off")
                  ) : (
                    <>
                      {offLimitReached && (
                        <View className="mb-2 flex-row items-center gap-1.5">
                          <Feather name="alert-circle" size={12} color="#dc2626" />
                          <Text className="text-xs font-medium text-red-600">Maximum days off reached for this day.</Text>
                        </View>
                      )}
                      <View className="flex-row gap-2">
                        <Pressable
                          onPress={() => setPending((p) => ({ ...p, [date]: "in" }))}
                          className={`flex-1 flex-row items-center justify-center gap-1.5 rounded-lg border-2 py-2 ${
                            choice === "in" ? "border-green-600 bg-green-600" : "border-green-300 bg-white"
                          }`}
                        >
                          <Feather name="check-circle" size={14} color={choice === "in" ? "white" : "#15803d"} />
                          <Text className={`text-sm font-bold ${choice === "in" ? "text-white" : "text-green-700"}`}>IN</Text>
                        </Pressable>
                        <Pressable
                          onPress={() => setPending((p) => ({ ...p, [date]: "off" }))}
                          disabled={offLimitReached}
                          className={`flex-1 flex-row items-center justify-center gap-1.5 rounded-lg border-2 py-2 disabled:opacity-40 ${
                            choice === "off" ? "border-red-600 bg-red-600" : "border-red-300 bg-white"
                          }`}
                        >
                          <Feather name="x-circle" size={14} color={choice === "off" ? "white" : "#b91c1c"} />
                          <Text className={`text-sm font-bold ${choice === "off" ? "text-white" : "text-red-700"}`}>OFF</Text>
                        </Pressable>
                      </View>
                    </>
                  )}
                </View>
              );
            })}

            {allSubmitted ? (
              <View className="mt-2 flex-row items-center justify-center gap-2 rounded-lg bg-green-50 py-2.5">
                <Feather name="check-circle" size={16} color="#15803d" />
                <Text className="text-sm font-medium text-green-700">All days submitted. Thank you!</Text>
              </View>
            ) : (
              <Pressable
                onPress={handleSubmit}
                disabled={submitting || !anyPending}
                className="mt-2 flex-row items-center justify-center gap-2 rounded-lg bg-slate-900 py-3 disabled:opacity-40"
              >
                {submitting ? <ActivityIndicator color="white" /> : <Feather name="send" size={16} color="white" />}
                <Text className="font-semibold text-white">{submitting ? "Submitting..." : "Submit Availability"}</Text>
              </Pressable>
            )}
          </>
        )}
        {!loadError && (
          <HolidayRequestSection
            requests={holidays}
            onChanged={async () => {
              await Promise.all([loadHolidays(), load()]);
            }}
          />
        )}
      </KeyboardAwareScrollView>
    </SafeAreaView>
  );
}
