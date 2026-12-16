import { useCallback, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { useMarkReadOnFocus } from "@/lib/notifications";
import { loadEscalations, needsAnswer, type Escalation } from "@/lib/escalations";
import { EscalationRecord } from "@/components/escalation-record";

// The driver's customer escalations, newest first; those still waiting for
// their side are marked. Escalation notifications open here (see _layout.tsx
// and notifications.ts). Tapping one opens escalation/[id].

const STATUS: Record<Escalation["status"], { label: string; className: string }> = {
  sent: { label: "Needs your answer", className: "bg-amber-100 text-amber-800" },
  responded: { label: "Answered", className: "bg-sky-100 text-sky-800" },
  appealed: { label: "Appealed to Amazon", className: "bg-marine-100 text-marine-800" },
  closed: { label: "Closed", className: "bg-slate-100 text-slate-600" },
  removed: { label: "Removed", className: "bg-emerald-100 text-emerald-800" },
  stands: { label: "Stands", className: "bg-red-100 text-red-700" },
};

const ukDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "");

export default function EscalationsScreen() {
  useMarkReadOnFocus("escalation");
  const router = useRouter();
  const [rows, setRows] = useState<Escalation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const result = await loadEscalations();
    setError(result.error);
    if (!result.error) setRows(result.rows);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  return (
    <SafeAreaView className="flex-1 bg-canvas">
      <View className="flex-row items-center border-b border-slate-200 bg-white px-4 py-3">
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/performance"))} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back">
          <Feather name="chevron-left" size={24} color="#64748b" />
        </Pressable>
        <Text className="ml-2 text-lg font-bold text-slate-900">Customer escalations</Text>
      </View>

      {rows == null && !error ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator />
        </View>
      ) : error && rows == null ? (
        <View className="flex-1 items-center justify-center px-8">
          <Text className="text-center text-sm text-slate-500">Couldn&apos;t load your escalations. Check your connection and try again.</Text>
        </View>
      ) : (
        <FlatList
          data={rows ?? []}
          keyExtractor={(r) => r.id}
          contentContainerClassName="p-4"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={async () => {
                setRefreshing(true);
                await load();
                setRefreshing(false);
              }}
            />
          }
          ListHeaderComponent={
            <>
            <EscalationRecord />
            <Text className="mb-3 text-sm text-slate-500">
              When a customer complains to Amazon about a delivery, it comes here. Tell us your side — the office uses it to challenge the complaint with Amazon.
            </Text>
            </>
          }
          ListEmptyComponent={
            <View className="items-center py-16">
              <Feather name="smile" size={28} color="#cbd5e1" />
              <Text className="mt-3 text-sm text-slate-500">No customer escalations. Keep it up!</Text>
            </View>
          }
          renderItem={({ item }) => {
            const s = STATUS[item.status];
            return (
              <Pressable
                onPress={() => router.push({ pathname: "/escalation/[id]", params: { id: item.id } })}
                accessibilityRole="button"
                className={`mb-2.5 rounded-xl border p-4 active:bg-slate-50 ${needsAnswer(item) ? "border-amber-300 bg-amber-50" : "border-slate-200 bg-white"}`}
              >
                <View className="flex-row items-start justify-between">
                  <Text className="flex-1 pr-2 text-sm font-semibold text-slate-900">{item.defect ?? "Customer feedback"}</Text>
                  <Text className={`overflow-hidden rounded-full px-2 py-0.5 text-xs font-semibold ${s.className}`}>{s.label}</Text>
                </View>
                <Text className="mt-1 text-xs text-slate-500">
                  Delivery {ukDate(item.occurred_on)}
                  {needsAnswer(item) && item.driver_due_at ? ` · answer by ${ukDate(item.driver_due_at)}` : ""}
                </Text>
              </Pressable>
            );
          }}
        />
      )}
    </SafeAreaView>
  );
}
