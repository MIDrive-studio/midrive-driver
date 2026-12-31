import { useCallback, useState } from "react";
import { useFocusEffect, useRouter } from "expo-router";
import { ActivityIndicator, Alert, Image, Pressable, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { useAuth } from "@/lib/auth-context";
import { KeyboardAwareScrollView } from "@/components/keyboard-aware-scroll-view";
import { pickPhoto, type PickedPhoto } from "@/lib/document-upload";
import { latestAddressChange, sendAddressChange, withdrawChange, type AddressChange } from "@/lib/detail-changes";

// Changing home address (the user, 31 Dec 2026): the new address and a photo
// of a recent letter or bill showing it, sent to the office to approve. See
// lib/detail-changes.ts.

const addressOf = (parts: (string | null | undefined)[]) => parts.filter((p) => p && p.trim()).join(", ") || "—";

function Field(props: { label: string; value: string; onChangeText: (v: string) => void; caps?: "words" | "characters" }) {
  return (
    <View className="mb-4">
      <Text className="mb-1 text-sm font-medium text-slate-700">{props.label}</Text>
      <TextInput
        value={props.value}
        onChangeText={props.onChangeText}
        autoCapitalize={props.caps ?? "words"}
        className="rounded-lg border border-slate-300 bg-white px-4 py-3 text-slate-900"
      />
    </View>
  );
}

export default function ChangeAddressScreen() {
  const { driver } = useAuth();
  const router = useRouter();
  const [latest, setLatest] = useState<AddressChange | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [line1, setLine1] = useState("");
  const [line2, setLine2] = useState("");
  const [city, setCity] = useState("");
  const [postcode, setPostcode] = useState("");
  const [proof, setProof] = useState<PickedPhoto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!driver) return;
    setLatest(await latestAddressChange(driver.id).catch(() => null));
    setLoaded(true);
  }, [driver]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  if (!driver) return null;
  const waiting = latest?.status === "pending" ? latest : null;

  async function addPhoto(fromCamera: boolean) {
    setError(null);
    const { photo, error: pickError } = await pickPhoto(fromCamera);
    if (pickError) setError(pickError);
    if (photo) setProof(photo);
  }

  async function send() {
    if (!driver) return;
    setError(null);
    setBusy(true);
    const problem = await sendAddressChange(driver, { line1, line2, city, postcode }, proof);
    setBusy(false);
    if (problem) {
      setError(problem);
      return;
    }
    setLine1("");
    setLine2("");
    setCity("");
    setPostcode("");
    setProof(null);
    await load();
  }

  function withdraw(id: string) {
    Alert.alert("Withdraw this change?", "The office won't see it. You can send a corrected one after.", [
      { text: "Keep it", style: "cancel" },
      {
        text: "Withdraw",
        style: "destructive",
        onPress: async () => {
          const problem = await withdrawChange("address", id);
          if (problem) setError(problem);
          await load();
        },
      },
    ]);
  }

  return (
    <SafeAreaView className="flex-1 bg-slate-50">
      <KeyboardAwareScrollView contentContainerClassName="px-6 pb-24 pt-6" keyboardShouldPersistTaps="handled">
        <Pressable onPress={() => router.back()} className="mb-4 self-start py-1">
          <Text className="text-sm font-medium text-slate-600">&larr; Back</Text>
        </Pressable>

        <Text className="mb-1 text-2xl font-bold text-slate-900">Change address</Text>
        <Text className="mb-5 text-slate-500">
          Send your new address with a photo of a recent letter or bill that shows your name and that address. The
          office checks it and updates your record.
        </Text>

        <View className="mb-5 rounded-xl border border-line bg-white p-4">
          <Text className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Saved now</Text>
          <Text className="text-sm text-slate-700">{addressOf([driver.address_line1, driver.address_line2, driver.city, driver.postcode])}</Text>
        </View>

        {error && (
          <View className="mb-4 rounded-lg bg-red-50 px-4 py-3">
            <Text className="text-sm text-red-700">{error}</Text>
          </View>
        )}

        {!loaded ? (
          <ActivityIndicator />
        ) : waiting ? (
          <View className="rounded-xl border border-amber-300 bg-amber-50 p-4">
            <Text className="text-sm font-semibold text-amber-900">Waiting for the office to approve</Text>
            <Text className="mt-1 text-sm text-amber-900">{addressOf([waiting.address_line1, waiting.address_line2, waiting.city, waiting.postcode])}</Text>
            <Text className="mt-1 text-xs text-amber-800">You&apos;ll get a notification when it&apos;s decided.</Text>
            <Pressable onPress={() => withdraw(waiting.id)} className="mt-3 self-start py-1">
              <Text className="text-sm font-medium text-amber-900 underline">Withdraw it to send a different one</Text>
            </Pressable>
          </View>
        ) : (
          <>
            {latest?.status === "rejected" && (
              <View className="mb-4 rounded-lg border border-line bg-white px-4 py-3">
                <Text className="text-sm font-semibold text-slate-900">Your last change wasn&apos;t approved</Text>
                {latest.review_note ? <Text className="mt-0.5 text-sm text-slate-600">The office said: {latest.review_note}</Text> : null}
              </View>
            )}
            <Text className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">New address</Text>
            <Field label="Address Line 1" value={line1} onChangeText={setLine1} />
            <Field label="Address Line 2 (optional)" value={line2} onChangeText={setLine2} />
            <Field label="Town or City" value={city} onChangeText={setCity} />
            <Field label="Postcode" value={postcode} onChangeText={(v) => setPostcode(v.toUpperCase())} caps="characters" />

            <Text className="mb-2 text-sm font-medium text-slate-700">Proof of address</Text>
            <Text className="mb-3 text-xs text-slate-500">
              A utility bill, bank statement, council tax letter or tenancy agreement from the last 3 months.
            </Text>
            {proof ? (
              <View className="mb-4">
                <Image source={{ uri: proof.uri }} className="h-48 w-full rounded-lg" resizeMode="cover" />
                <Pressable onPress={() => setProof(null)} className="mt-2 self-start py-1">
                  <Text className="text-sm font-medium text-slate-600 underline">Use a different photo</Text>
                </Pressable>
              </View>
            ) : (
              <View className="mb-4 flex-row gap-2">
                <Pressable onPress={() => void addPhoto(true)} className="flex-1 flex-row items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white py-3">
                  <Feather name="camera" size={16} color="#334155" />
                  <Text className="font-medium text-slate-700">Take photo</Text>
                </Pressable>
                <Pressable onPress={() => void addPhoto(false)} className="flex-1 flex-row items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white py-3">
                  <Feather name="image" size={16} color="#334155" />
                  <Text className="font-medium text-slate-700">Choose photo</Text>
                </Pressable>
              </View>
            )}

            <Pressable onPress={send} disabled={busy} className="mt-1 items-center rounded-lg bg-slate-900 py-3 disabled:opacity-50">
              {busy ? <ActivityIndicator color="white" /> : <Text className="font-semibold text-white">Send to the office</Text>}
            </Pressable>
          </>
        )}
      </KeyboardAwareScrollView>
    </SafeAreaView>
  );
}
