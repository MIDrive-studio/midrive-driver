import { useEffect, useRef, useState } from "react";
import { AppState, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Updates from "expo-updates";

// "Update ready -- tap to restart" (the user, 23 Dec 2026). An over-the-air
// update is downloaded in the background but only runs after the app is
// closed and opened again -- in practice two restarts, so a fix could sit on a
// driver's phone for days. This checks whenever the app comes to the front,
// downloads anything new, and once it's ready offers a one-tap restart onto
// it. Nothing is forced: the driver chooses when (not mid van check).
//
// Hidden in development builds and wherever updates are switched off.

const CHECK_EVERY_MS = 30 * 60 * 1000;

export function UpdateReadyBar() {
  const { isUpdatePending } = Updates.useUpdates();
  const insets = useSafeAreaInsets();
  const [restarting, setRestarting] = useState(false);
  const lastCheck = useRef(0);

  useEffect(() => {
    if (__DEV__ || !Updates.isEnabled) return;

    const check = async () => {
      if (Date.now() - lastCheck.current < CHECK_EVERY_MS) return;
      lastCheck.current = Date.now();
      try {
        const result = await Updates.checkForUpdateAsync();
        if (result.isAvailable) await Updates.fetchUpdateAsync();
      } catch {
        // Offline or the update server is busy: try again next time.
      }
    };

    void check();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void check();
    });
    return () => subscription.remove();
  }, []);

  if (__DEV__ || !Updates.isEnabled || !isUpdatePending) return null;

  return (
    <View pointerEvents="box-none" style={{ position: "absolute", left: 0, right: 0, top: insets.top + 6, alignItems: "center", zIndex: 50 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="An update to MiDrive DA is ready. Tap to restart the app and use it."
        disabled={restarting}
        onPress={() => {
          setRestarting(true);
          Updates.reloadAsync().catch(() => setRestarting(false));
        }}
        className="flex-row items-center rounded-full bg-marine-700 px-4 py-2.5 shadow-lg active:opacity-80"
      >
        <Text className="text-sm font-semibold text-white">{restarting ? "Restarting…" : "Update ready — tap to restart"}</Text>
      </Pressable>
    </View>
  );
}
