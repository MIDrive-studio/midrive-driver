import { useCallback, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Image, Pressable, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { CameraView, useCameraPermissions } from "expo-camera";
import { Feather } from "@expo/vector-icons";
import { useAuth } from "@/lib/auth-context";
import { todayISODate } from "@/lib/dates";
import { VanOutline } from "@/components/van-outline";
import { useFramingGuidance } from "@/lib/framing-guidance";
import { useLandscapeWhileFocused } from "@/lib/orientation";
import { isPoorQuality, prepareCapture } from "@/lib/inspection";
import { enqueuePhoto, kickSync } from "@/lib/inspection-sync";
import { useVehicleCheck } from "@/lib/vehicle-check-context";
import { POSITIONS, POSITION_INSTRUCTIONS, POSITION_KEYS, type CapturedPhoto, type InspectionPosition } from "@/types/inspection";

// The guided camera.
//
// The screen turns sideways, and most of it is the live preview with a van
// outline over it, because that is the instruction: move until the real van
// sits inside the shape. Everything else on screen is deliberately small -- which angle this
// is, how far through you are, and one button.
//
// Each photograph is queued for upload the moment it is accepted, and the
// driver moves straight on to the next corner without waiting for it. A
// driver in a yard has patchy signal, and waiting on nine round trips in a
// row is exactly the kind of thing that leaves someone stuck watching a
// spinner. The actual sending happens in the background -- see
// lib/inspection-sync.ts -- on the spot if signal is good, the next time the
// app is open if it was not. Nothing here needs to know which.

export default function CaptureScreen() {
  const router = useRouter();
  const { driver } = useAuth();
  const { inspectionId, vehicle, photos, setPhoto, activePosition, setActivePosition, capturedCount } =
    useVehicleCheck();

  const cameraRef = useRef<CameraView | null>(null);
  const [permission, requestPermission] = useCameraPermissions();

  const [capturing, setCapturing] = useState(false);
  const [pending, setPending] = useState<CapturedPhoto | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The 16:9 picture box, sized to the space once it is known.
  const [frame, setFrame] = useState<{ width: number; height: number } | null>(null);

  useLandscapeWhileFocused();

  // Which angle is on screen lives in the walk-around's own state, not here, so
  // that going back from the review screen to retake one photograph returns to
  // this camera rather than stacking a second one on top of it.
  const index = Math.max(POSITION_KEYS.indexOf(activePosition), 0);
  const position = POSITIONS[index];
  const setIndex = (next: number) => setActivePosition(POSITION_KEYS[next]);
  // Off for the dashboard: that shot is taken over the top of the steering
  // wheel with the phone tilted down, so a "hold it upright" prompt would be
  // asking for a worse photograph than the one the driver is about to take.
  const guidance = useFramingGuidance(
    pending === null && permission?.granted === true && position.key !== "dashboard"
  );

  const done = useMemo(() => POSITION_KEYS.filter((key) => Boolean(photos[key])), [photos]);

  const advance = useCallback(() => {
    // The next angle that has not been done, wrapping round. A driver who went
    // back to retake the front gets sent on to whatever is still missing rather
    // than made to walk the van again.
    const remaining = POSITION_KEYS.map((key, position) => ({ key, position })).filter(
      ({ key, position: at }) => at !== index && !photos[key]
    );

    if (remaining.length === 0) {
      router.push("/vehicle-check/review");
      return;
    }

    const after = remaining.find(({ position: at }) => at > index) ?? remaining[0];
    setActivePosition(POSITION_KEYS[after.position]);
  }, [index, photos, router, setActivePosition]);

  async function capture() {
    if (!cameraRef.current || capturing) return;

    setCapturing(true);
    setError(null);

    try {
      const shot = await cameraRef.current.takePictureAsync({ quality: 0.9, skipProcessing: false });
      if (!shot?.uri) throw new Error("The camera did not return a photograph.");

      setPending(await prepareCapture(shot.uri, position.key as InspectionPosition, true));
    } catch (captureError) {
      setError((captureError as Error).message);
    }

    setCapturing(false);
  }

  async function accept(photo: CapturedPhoto) {
    if (!inspectionId || !driver || !vehicle) return;

    setSaving(true);
    setError(null);

    try {
      setPhoto(photo);
      await enqueuePhoto(
        {
          inspectionId,
          driverId: driver.id,
          companyId: driver.company_id,
          siteId: driver.site_id,
          vehicleId: vehicle.vehicle_id,
          registration: vehicle.registration,
          date: todayISODate(),
        },
        photo
      );
      kickSync();
      setPending(null);

      // `photos` here is the value from this render, which does not yet include
      // the one just taken -- hence excluding it by name rather than trusting
      // the map. Anything left means there is another corner to walk to.
      const remaining = POSITION_KEYS.filter((key) => key !== photo.position && !photos[key]);
      if (remaining.length === 0) router.push("/vehicle-check/review");
      else advance();
    } catch (queueError) {
      // Only a local-storage failure reaches here -- enqueuePhoto writes to
      // the phone, not the network. That is rare enough, and serious enough
      // (there may be nowhere to keep the photograph at all), that it is
      // worth stopping for rather than carrying on as if it were queued.
      setError(`That photograph could not be saved — ${(queueError as Error).message}. Try again.`);
      setPending(null);
    }

    setSaving(false);
  }

  function abandon() {
    Alert.alert(
      "Leave the vehicle check?",
      capturedCount > 0
        ? `You have taken ${capturedCount} of ${POSITION_KEYS.length}. They are saved — you can pick up where you left off.`
        : "Nothing has been taken yet.",
      [
        { text: "Keep going", style: "cancel" },
        { text: "Leave", style: "destructive", onPress: () => router.dismissAll() },
      ]
    );
  }

  // --- Permission -----------------------------------------------------------

  if (!permission) {
    return (
      <View className="flex-1 items-center justify-center bg-marine-950">
        <ActivityIndicator color="#ffffff" />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-marine-950 px-8">
        <Feather name="camera-off" size={32} color="#82aee1" />
        <Text className="mt-4 text-center text-lg font-bold text-white">The camera is off</Text>
        <Text className="mt-2 text-center text-sm leading-5 text-marine-200">
          A vehicle check is eight photographs of your van, so MiDrive needs the camera. Nothing is recorded until you
          press the button.
        </Text>
        <Pressable
          onPress={requestPermission}
          accessibilityRole="button"
          className="mt-6 rounded-xl bg-white px-6 py-3.5 active:bg-marine-100"
        >
          <Text className="text-base font-bold text-marine-800">Allow the camera</Text>
        </Pressable>
        <Pressable onPress={() => router.back()} accessibilityRole="button" className="mt-3 px-6 py-3">
          <Text className="text-sm font-semibold text-marine-200">Not now</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  // --- Confirming a shot ----------------------------------------------------
  //
  // Sideways like the camera, so the photograph is shown the way it was taken:
  // the picture on the left, the decision on the right.

  if (pending) {
    const poor = isPoorQuality(pending);

    return (
      <View className="flex-1 flex-row bg-marine-950">
        <SafeAreaView edges={["left", "top", "bottom"]} className="flex-1 py-3 pl-3 pr-2">
          <Image
            source={{ uri: pending.uri }}
            resizeMode="contain"
            className="flex-1 rounded-xl bg-black"
            accessibilityLabel={`The ${position.label} photograph you have just taken`}
          />
        </SafeAreaView>

        <SafeAreaView edges={["right", "top", "bottom"]} className="w-64 justify-between py-3 pl-2 pr-4">
          <View>
            <Text className="text-xs font-semibold uppercase tracking-widest text-marine-300">{position.label}</Text>
            <Text className="text-lg font-bold text-white">{poor ? "That photograph is too poor to use" : "Happy with that?"}</Text>

            {poor && (
              <View className="mt-2 rounded-xl border border-warn-line bg-warn-surface px-3 py-2">
                <Text className="text-xs font-semibold text-warn-strong">Not much detail came through</Text>
                <Text className="mt-0.5 text-[11px] leading-4 text-warn">
                  It usually means the phone moved, the van was too dark, or something was over the lens. Wipe the lens,
                  hold still for a second and take it again.
                </Text>
              </View>
            )}

            {error && (
              <View className="mt-2 rounded-xl border border-bad-line bg-bad-surface px-3 py-2">
                <Text className="text-xs text-bad-strong">{error}</Text>
              </View>
            )}
          </View>

          <View className="gap-2">
            {/* Using a poor photograph stays possible, and is recorded as such.
                Blocking it entirely would strand a driver whose van is parked in
                a dark corner with no way to finish the check and start work. The
                office sees the override on the photograph and can judge it. */}
            <Pressable
              onPress={() => accept(poor ? { ...pending, overridden: true } : pending)}
              disabled={saving}
              accessibilityRole="button"
              className={`flex-row items-center justify-center gap-2 rounded-xl px-5 py-3.5 ${
                saving ? "bg-marine-400" : poor ? "border border-marine-600 active:bg-marine-900" : "bg-white active:bg-marine-100"
              }`}
            >
              {saving && <ActivityIndicator color={poor ? "#ffffff" : "#16345a"} />}
              <Text className={`text-base font-bold ${poor ? "text-marine-200" : "text-marine-800"}`}>
                {saving ? "Saving…" : poor ? "Use it anyway" : "Use photo"}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setPending(null)}
              disabled={saving}
              accessibilityRole="button"
              className="items-center rounded-xl border border-marine-700 px-5 py-3.5 active:bg-marine-900"
            >
              <Text className="text-base font-bold text-white">Retake</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      </View>
    );
  }

  // --- The camera -----------------------------------------------------------
  //
  // Sideways, with the preview shown at exactly the photograph's shape, so
  // what is on screen is what is taken. Filling the whole screen with the
  // preview, as this once did, cropped the camera's picture to the phone's
  // shape: the van looked close on screen and far away in the photograph, and
  // drivers learned to stand too far back.
  //
  // The shape is 16:9: a van is long and low, and at 4:3 a wide phone showed
  // the picture between two broad black bands. The camera still takes 4:3 --
  // iPhones always do -- so the preview is the camera's 4:3 view with its top
  // and bottom hidden, and prepareCapture crops the photograph to the same
  // middle strip. The angle and instructions sit to the left, the shutter to
  // the right.

  return (
    <View className="flex-1 flex-row bg-black">
      <SafeAreaView edges={["left", "top", "bottom"]} className="w-40 justify-between py-3 pl-3 pr-2">
        <View>
          <View className="flex-row items-start justify-between">
            <Pressable
              onPress={abandon}
              accessibilityRole="button"
              accessibilityLabel="Leave the vehicle check"
              hitSlop={10}
              className="h-10 w-10 items-center justify-center rounded-full bg-white/10"
            >
              <Feather name="x" size={18} color="#ffffff" />
            </Pressable>
          </View>
          <Text className="mt-3 text-[11px] font-semibold uppercase tracking-widest text-marine-200">
            {vehicle?.registration ?? "Vehicle check"}
          </Text>
          <Text className="text-lg font-bold text-white">{position.label}</Text>
          <Text className="text-xs text-marine-200">
            {index + 1} of {POSITION_KEYS.length}
          </Text>
        </View>

        <View>
          <View className={`flex-row items-center gap-1.5 self-start rounded-full px-2.5 py-1.5 ${guidance.ok ? "bg-white/10" : "bg-warn-strong/90"}`}>
            <Feather name={guidance.ok ? "check-circle" : "smartphone"} size={12} color={guidance.ok ? "#a7f3d0" : "#ffffff"} />
            <Text className="flex-shrink text-[11px] font-semibold text-white">{guidance.message}</Text>
          </View>
          <Text className="mt-2 text-[11px] leading-4 text-white/80">
            {POSITION_INSTRUCTIONS[position.key as InspectionPosition]}
          </Text>
          {error && (
            <View className="mt-2 rounded-lg bg-bad-strong/90 px-2.5 py-2">
              <Text className="text-[11px] text-white">{error}</Text>
            </View>
          )}
        </View>
      </SafeAreaView>

      {/* The picture, 16:9, as large as the space allows. */}
      <View
        className="flex-1 items-center justify-center"
        onLayout={(event) => {
          const { width, height } = event.nativeEvent.layout;
          setFrame(fitSixteenByNine(width, height));
        }}
      >
        {frame && (
          <View style={{ width: frame.width, height: frame.height }} className="overflow-hidden">
            {/* The camera's whole 4:3 view, centred, with the strip outside
                the 16:9 box hidden -- the same strip the photo is cropped to. */}
            <View style={{ position: "absolute", left: 0, width: frame.width, height: (frame.width * 3) / 4, top: (frame.height - (frame.width * 3) / 4) / 2 }}>
              <CameraView ref={cameraRef} style={{ flex: 1 }} facing="back" ratio="4:3" />
            </View>

            {/* The outline. This is the feature: look through the phone, move
                until the real van fills the shape, press the button. Inside
                the picture's own frame, so lining the van up with it lines it
                up in the photograph. pointerEvents none so it never swallows a
                tap. */}
            <View className="absolute inset-0 p-2" pointerEvents="none">
              <VanOutline
                shape={position.guide}
                colour={guidance.ok ? "#34d399" : "#ffffff"}
                strokeWidth={6}
                opacity={guidance.ok ? 0.9 : 0.45}
              />
            </View>
          </View>
        )}
      </View>

      <SafeAreaView edges={["right", "top", "bottom"]} className="w-28 items-center justify-between py-3 pl-2 pr-3">
        <View className="h-12 items-center justify-center">
          {done.length > 0 && (
            <Pressable
              onPress={() => router.push("/vehicle-check/review")}
              accessibilityRole="button"
              accessibilityLabel="Review the photographs taken so far"
              className="items-center"
            >
              <Feather name="grid" size={20} color="#ffffff" />
              <Text className="mt-0.5 text-[11px] font-semibold text-white">
                {done.length}/{POSITION_KEYS.length}
              </Text>
            </Pressable>
          )}
        </View>

        {/* 72px, well over the thumb-target minimum, and reachable without
            looking -- which is the point, because the driver is looking at the
            van through the screen, not at the button. */}
        <Pressable
          onPress={capture}
          disabled={capturing}
          accessibilityRole="button"
          accessibilityLabel={`Take the ${position.label} photograph`}
          className="h-[72px] w-[72px] items-center justify-center rounded-full border-4 border-white/70 active:border-white"
        >
          <View className={`h-[54px] w-[54px] rounded-full ${capturing ? "bg-marine-300" : "bg-white"}`}>
            {capturing && <ActivityIndicator className="mt-4" color="#16345a" />}
          </View>
        </Pressable>

        {/* Progress as eight dots rather than a bar: each one is an angle, and
            they are tappable so a driver can go back and redo one. Two rows of
            four, to fit the narrow column. */}
        <View className="items-center">
          {photos[position.key as InspectionPosition] && (
            <View className="mb-1.5 flex-row items-center gap-1">
              <Feather name="check-circle" size={12} color="#34d399" />
              <Text className="text-[11px] font-semibold text-white">Taken</Text>
            </View>
          )}
          <View className="w-[76px] flex-row flex-wrap justify-center gap-1.5">
            {POSITIONS.map((option, at) => {
              const captured = Boolean(photos[option.key]);
              return (
                <Pressable
                  key={option.key}
                  onPress={() => setIndex(at)}
                  accessibilityRole="button"
                  accessibilityLabel={`${option.label}${captured ? ", taken" : ", not taken yet"}`}
                  hitSlop={6}
                  className={`h-2.5 rounded-full ${at === index ? "w-5 bg-white" : captured ? "w-2.5 bg-ok" : "w-2.5 bg-white/35"}`}
                />
              );
            })}
          </View>
        </View>
      </SafeAreaView>
    </View>
  );
}

/** The largest 16:9 box that fits inside width x height. */
function fitSixteenByNine(width: number, height: number): { width: number; height: number } {
  return width / height > 16 / 9
    ? { width: Math.floor((height * 16) / 9), height: Math.floor(height) }
    : { width: Math.floor(width), height: Math.floor((width * 9) / 16) };
}
