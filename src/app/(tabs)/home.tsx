import { Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useAuth } from "@/lib/auth-context";
import { useUnreadNotifications } from "@/lib/notifications";
import { ProfileCompletionCard } from "@/components/profile-completion-card";
import { ShiftCard } from "@/components/shift-card";
import { NavTile } from "@/components/nav-tile";
import { HomeAvailabilityTile } from "@/components/home-availability-tile";
import { AccidentReportTile } from "@/components/accident-report-tile";
import { TomorrowCard } from "@/components/tomorrow-card";
import { VehicleCheckTile } from "@/components/vehicle-check-tile";

// A driver opens this in a yard, on a phone, usually in a hurry, to find out
// what they are doing. So today's job comes first and everything else follows.
//
// The only coloured control on the screen used to be Sign out, top right,
// which made logging out the most prominent thing a driver could press.
//
// The block below the vehicle check used to answer "what am I doing today" --
// it now answers "what is tomorrow", which is the question this screen cannot
// otherwise answer for a driver deciding tonight whether they are in. See
// tomorrow-card.tsx for why today's own assignment deliberately has no home
// here any more.

export default function HomeScreen() {
  const { driver, signOut } = useAuth();
  const router = useRouter();
  const unread = useUnreadNotifications();

  if (!driver) return null;

  const firstName = driver.full_name.trim().split(/\s+/)[0];
  const badge = unread > 9 ? "9+" : String(unread);

  return (
    <SafeAreaView className="flex-1 bg-canvas">
      <ScrollView contentContainerClassName="px-5 pb-8 pt-4">
        <View className="mb-4 flex-row items-center justify-between">
          <View className="flex-1 pr-3">
            <Text className="text-sm text-ink-subtle">Good to see you</Text>
            <Text className="text-2xl font-bold text-ink" numberOfLines={1}>
              {firstName}
            </Text>
          </View>

          {/* Your details -- personal, address and bank, any time (the user, 31
              Dec 2026: there was no way back to them once a profile was done). */}
          <Pressable
            onPress={() => router.push("/complete-profile")}
            accessibilityRole="button"
            accessibilityLabel="Your details"
            hitSlop={8}
            className="mr-2 h-11 w-11 items-center justify-center rounded-full bg-surface"
          >
            <Feather name="user" size={18} color="#64748b" />
          </Pressable>

          {/* Notifications: availability requests, scorecards, payslips -- see
              lib/notifications.ts. The red count is the unread ones. */}
          <Pressable
            onPress={() => router.push("/notifications")}
            accessibilityRole="button"
            accessibilityLabel={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
            hitSlop={8}
            className="mr-2 h-11 w-11 items-center justify-center rounded-full bg-surface"
          >
            <Feather name="bell" size={18} color="#64748b" />
            {unread > 0 && (
              <View className="absolute -right-0.5 -top-0.5 min-w-[18px] items-center rounded-full bg-red-600 px-1">
                <Text className="text-[10px] font-bold leading-[18px] text-white">{badge}</Text>
              </View>
            )}
          </Pressable>

          {/* A quiet icon on a 44px target rather than the one piece of colour
              on the screen. */}
          <Pressable
            onPress={() => signOut()}
            accessibilityRole="button"
            accessibilityLabel="Sign out"
            hitSlop={8}
            className="h-11 w-11 items-center justify-center rounded-full bg-surface"
          >
            <Feather name="log-out" size={18} color="#64748b" />
          </Pressable>
        </View>

        <VehicleCheckTile />

        <TomorrowCard />

        <ProfileCompletionCard driver={driver} />

        <ShiftCard driver={driver} />

        <Text className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wide text-ink-subtle">
          Everything else
        </Text>

        <View className="flex-row flex-wrap justify-between gap-y-3">
          <HomeAvailabilityTile />
          <NavTile icon="credit-card" label="Payroll" subtitle="This week's pay & history" href="/(tabs)/payroll" />
          <NavTile icon="bar-chart-2" label="Performance" subtitle="Score, tier & rank" href="/(tabs)/performance" />
        </View>

        <AccidentReportTile />
      </ScrollView>
    </SafeAreaView>
  );
}
