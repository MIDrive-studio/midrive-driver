import { useCallback, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { loadNotifications, markAllRead, notificationTab, type DriverNotification } from "@/lib/notifications";

// Everything the office has told this driver, newest first: availability
// requests, scorecards, payslips. Opening the list marks them all read (the
// unread ones keep their highlight until the driver leaves); tapping one goes
// to the tab it's about.

const ICONS: Record<string, keyof typeof Feather.glyphMap> = {
  availability_request: "calendar",
  payslip: "credit-card",
  scorecard: "bar-chart-2",
  escalation: "message-square",
};

function when(iso: string): string {
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (days < 1 && new Date().getDate() === d.getDate()) return `Today, ${time}`;
  if (days < 2) return `Yesterday, ${time}`;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export default function NotificationsScreen() {
  const router = useRouter();
  const [items, setItems] = useState<DriverNotification[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const list = await loadNotifications();
    if (!list) {
      setFailed(true);
      return;
    }
    setFailed(false);
    setItems(list);
    void markAllRead(list.filter((n) => !n.read_at).map((n) => n.id));
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  return (
    <SafeAreaView className="flex-1 bg-canvas">
      <View className="flex-row items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
        <Text className="text-lg font-bold text-slate-900">Notifications</Text>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
          <Feather name="x" size={22} color="#64748b" />
        </Pressable>
      </View>

      {items == null && !failed ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator />
        </View>
      ) : failed && items == null ? (
        <View className="flex-1 items-center justify-center px-8">
          <Text className="text-center text-sm text-slate-500">Couldn&apos;t load your notifications. Check your connection and pull down to try again.</Text>
        </View>
      ) : (
        <FlatList
          data={items ?? []}
          keyExtractor={(n) => n.id}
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
          ListEmptyComponent={
            <View className="items-center py-16">
              <Feather name="bell" size={28} color="#cbd5e1" />
              <Text className="mt-3 text-sm text-slate-500">Nothing yet. New availability requests, scorecards and payslips will show here.</Text>
            </View>
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() => router.replace(notificationTab(item.type))}
              accessibilityRole="button"
              accessibilityLabel={`${item.title}. ${item.body}`}
              className={`mb-2.5 flex-row rounded-xl border p-4 active:bg-slate-50 ${item.read_at ? "border-slate-200 bg-white" : "border-marine-200 bg-marine-50"}`}
            >
              <View className="mr-3 h-9 w-9 items-center justify-center rounded-full bg-white">
                <Feather name={ICONS[item.type] ?? "bell"} size={18} color="#1f5089" />
              </View>
              <View className="flex-1">
                <View className="flex-row items-start justify-between">
                  <Text className="flex-1 pr-2 text-sm font-bold text-slate-900">{item.title}</Text>
                  {!item.read_at && <View className="mt-1.5 h-2 w-2 rounded-full bg-red-600" />}
                </View>
                <Text className="mt-0.5 text-sm leading-5 text-slate-600">{item.body}</Text>
                <Text className="mt-1 text-xs text-slate-400">{when(item.created_at)}</Text>
              </View>
            </Pressable>
          )}
        />
      )}
    </SafeAreaView>
  );
}
