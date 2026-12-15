import { useCallback, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { countNeedingAnswer } from "@/lib/escalations";

// The way into a driver's customer escalations from the Performance tab --
// amber with a count while any are waiting for the driver's side. See
// app/escalations.tsx.
export function EscalationsCard() {
  const router = useRouter();
  const [waiting, setWaiting] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      void countNeedingAnswer().then((n) => {
        if (!cancelled) setWaiting(n);
      });
      return () => {
        cancelled = true;
      };
    }, [])
  );

  return (
    <Pressable
      onPress={() => router.push("/escalations")}
      accessibilityRole="button"
      className={`mb-4 flex-row items-center rounded-xl border p-4 active:opacity-80 ${waiting > 0 ? "border-amber-300 bg-amber-50" : "border-slate-200 bg-white"}`}
    >
      <Feather name="message-square" size={18} color={waiting > 0 ? "#b45309" : "#64748b"} />
      <View className="ml-3 flex-1">
        <Text className="text-sm font-semibold text-slate-900">Customer escalations</Text>
        <Text className="text-xs text-slate-500">
          {waiting > 0 ? `${waiting} waiting for your side` : "Customer complaints passed on by Amazon"}
        </Text>
      </View>
      <Feather name="chevron-right" size={18} color="#94a3b8" />
    </Pressable>
  );
}
