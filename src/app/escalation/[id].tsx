import { useCallback, useState } from "react";
import { ActivityIndicator, Alert, Image, Linking, Pressable, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import {
  canAnswer,
  ESCALATION_REASONS,
  loadEscalation,
  MAX_ESCALATION_PHOTOS,
  pickEscalationPhotos,
  submitEscalationResponse,
  type Escalation,
  type EscalationFile,
} from "@/lib/escalations";
import { KeyboardAwareScrollView } from "@/components/keyboard-aware-scroll-view";
import { readableScan } from "@/lib/scan-text";

// One customer escalation: what the customer said, anything the office
// attached (usually the POD photo), and the driver's side -- a few tick-box
// reasons, what happened in their own words, and up to four photos. Once
// Amazon decides, the result and Amazon's reasons show here too.

const ukDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "—");
const ukDateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";

export default function EscalationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [row, setRow] = useState<Escalation | null>(null);
  const [files, setFiles] = useState<EscalationFile[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [statement, setStatement] = useState("");
  const [reasons, setReasons] = useState<string[]>([]);
  const [photos, setPhotos] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await loadEscalation(id);
    setLoadError(result.error ?? (result.row ? null : "This escalation isn't available."));
    setRow(result.row);
    setFiles(result.files);
    if (result.row) {
      setStatement(result.row.driver_statement ?? "");
      setReasons(result.row.driver_reasons ?? []);
      setEditing(result.row.status === "sent");
    }
    setLoaded(true);
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  function toggleReason(reason: string) {
    setReasons((current) => (current.includes(reason) ? current.filter((r) => r !== reason) : [...current, reason]));
  }

  async function addPhotos(fromCamera: boolean) {
    const result = await pickEscalationPhotos(fromCamera, MAX_ESCALATION_PHOTOS - photos.length);
    if (result.error) setError(result.error);
    setPhotos((current) => [...current, ...result.uris].slice(0, MAX_ESCALATION_PHOTOS));
  }

  async function submit() {
    if (!statement.trim()) {
      setError("Please write what happened.");
      return;
    }
    setSaving(true);
    setError(null);
    const result = await submitEscalationResponse(id, statement, reasons, photos);
    setSaving(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    setPhotos([]);
    Alert.alert("Thank you", "Your side has been sent to the office.");
    void load();
  }

  const header = (
    <View className="flex-row items-center border-b border-slate-200 bg-white px-4 py-3">
      <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/escalations"))} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back">
        <Feather name="chevron-left" size={24} color="#64748b" />
      </Pressable>
      <Text className="ml-2 text-lg font-bold text-slate-900">Customer escalation</Text>
    </View>
  );

  if (!loaded || !row) {
    return (
      <SafeAreaView className="flex-1 bg-canvas">
        {header}
        <View className="flex-1 items-center justify-center px-8">
          {loaded ? <Text className="text-center text-sm text-slate-500">{loadError}</Text> : <ActivityIndicator />}
        </View>
      </SafeAreaView>
    );
  }

  const officeFiles = files.filter((f) => f.kind === "admin");
  const myFiles = files.filter((f) => f.kind === "driver");

  return (
    <SafeAreaView className="flex-1 bg-canvas">
      {header}
      <KeyboardAwareScrollView contentContainerClassName="p-4 pb-12" keyboardShouldPersistTaps="handled">
          {row.status === "removed" && (
            <View className="mb-4 rounded-xl bg-emerald-50 p-4">
              <Text className="font-semibold text-emerald-800">Removed — this won&apos;t count against you</Text>
              <Text className="mt-1 text-sm text-emerald-800">Amazon accepted the appeal.</Text>
            </View>
          )}
          {row.status === "stands" && (
            <View className="mb-4 rounded-xl bg-red-50 p-4">
              <Text className="font-semibold text-red-700">Amazon kept this escalation</Text>
              {row.outcome_reason ? <Text className="mt-1 text-sm text-red-700">{row.outcome_reason}</Text> : null}
            </View>
          )}
          {row.status === "appealed" && (
            <View className="mb-4 rounded-xl bg-marine-50 p-4">
              <Text className="text-sm text-marine-800">The office has appealed this to Amazon using your answer. You&apos;ll be told the result.</Text>
            </View>
          )}

          <View className="rounded-xl border border-slate-200 bg-white p-4">
            <Text className="text-base font-semibold text-slate-900">{row.defect ?? "Customer feedback"}</Text>
            <Text className="mt-1 text-xs text-slate-500">Delivery on {ukDate(row.occurred_on)}</Text>
            <Text className="mt-3 text-xs font-medium uppercase text-slate-400">What the customer said</Text>
            <Text className="mt-1 text-sm text-slate-800">{row.description ?? "—"}</Text>
            {row.package_scan ? (
              <>
                <Text className="mt-3 text-xs font-medium uppercase text-slate-400">How the parcel was scanned</Text>
                <Text className="mt-1 text-sm text-slate-800">{readableScan(row.package_scan)}</Text>
              </>
            ) : null}
            {row.delivery_address ? (
              <>
                <Text className="mt-3 text-xs font-medium uppercase text-slate-400">Delivery address</Text>
                <Text className="mt-1 text-sm text-slate-800">{row.delivery_address}</Text>
                {row.delivered_at ? (
                  <Text className="mt-0.5 text-xs text-slate-500">
                    Scanned{" "}
                    {new Date(row.delivered_at).toLocaleString("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                  </Text>
                ) : null}
              </>
            ) : null}
            <Text className="mt-3 text-xs font-medium uppercase text-slate-400">Tracking ID{row.tracking_ids.length === 1 ? "" : "s"}</Text>
            <Text className="mt-1 font-mono text-xs text-slate-700">{row.tracking_ids.join(", ")}</Text>
            {row.admin_note ? (
              <>
                <Text className="mt-3 text-xs font-medium uppercase text-slate-400">Note from the office</Text>
                <Text className="mt-1 text-sm text-slate-800">{row.admin_note}</Text>
              </>
            ) : null}
          </View>

          {officeFiles.length > 0 && (
            <View className="mt-4">
              <Text className="mb-2 text-sm font-semibold text-slate-900">Evidence</Text>
              <View className="flex-row flex-wrap gap-2">
                {officeFiles.map((f) =>
                  f.url && /\.(jpe?g|png|webp|heic)$/i.test(f.file_path) ? (
                    <Pressable key={f.id} onPress={() => f.url && Linking.openURL(f.url)}>
                      <Image source={{ uri: f.url }} className="h-28 w-28 rounded-lg bg-slate-200" />
                    </Pressable>
                  ) : (
                    <Pressable key={f.id} onPress={() => f.url && Linking.openURL(f.url)} className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                      <Text className="text-sm text-marine-700">{f.file_name ?? "Open file"}</Text>
                    </Pressable>
                  )
                )}
              </View>
            </View>
          )}

          <View className="mt-6">
            <Text className="text-base font-semibold text-slate-900">Your side</Text>
            {row.status === "sent" && row.driver_due_at ? <Text className="mt-0.5 text-xs text-amber-700">Please answer by {ukDateTime(row.driver_due_at)}</Text> : null}

            {editing && canAnswer(row) ? (
              <>
                <Text className="mt-3 text-xs font-medium text-slate-500">Tick anything that applies</Text>
                <View className="mt-2 flex-row flex-wrap gap-2">
                  {ESCALATION_REASONS.map((reason) => {
                    const on = reasons.includes(reason);
                    return (
                      <Pressable
                        key={reason}
                        onPress={() => toggleReason(reason)}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: on }}
                        className={`rounded-full border px-3 py-1.5 ${on ? "border-marine-600 bg-marine-600" : "border-slate-300 bg-white"}`}
                      >
                        <Text className={`text-xs ${on ? "text-white" : "text-slate-700"}`}>{reason}</Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text className="mt-4 text-xs font-medium text-slate-500">What happened</Text>
                <TextInput
                  value={statement}
                  onChangeText={setStatement}
                  multiline
                  placeholder="Tell us what happened at this delivery, in your own words."
                  className="mt-1 min-h-32 rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-900"
                  textAlignVertical="top"
                />

                <Text className="mt-4 text-xs font-medium text-slate-500">Photos (optional, up to {MAX_ESCALATION_PHOTOS})</Text>
                <View className="mt-2 flex-row flex-wrap gap-2">
                  {photos.map((uri) => (
                    <Pressable key={uri} onPress={() => setPhotos((p) => p.filter((x) => x !== uri))} accessibilityLabel="Remove photo">
                      <Image source={{ uri }} className="h-20 w-20 rounded-lg" />
                    </Pressable>
                  ))}
                  {photos.length + myFiles.length < MAX_ESCALATION_PHOTOS && (
                    <>
                      <Pressable onPress={() => void addPhotos(true)} className="h-20 w-20 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white">
                        <Feather name="camera" size={20} color="#64748b" />
                      </Pressable>
                      <Pressable onPress={() => void addPhotos(false)} className="h-20 w-20 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white">
                        <Feather name="image" size={20} color="#64748b" />
                      </Pressable>
                    </>
                  )}
                </View>

                {error ? <Text className="mt-3 text-sm text-red-600">{error}</Text> : null}

                <Pressable
                  onPress={() => void submit()}
                  disabled={saving}
                  className={`mt-5 items-center rounded-xl py-3.5 ${saving ? "bg-marine-300" : "bg-marine-600 active:bg-marine-700"}`}
                >
                  <Text className="font-semibold text-white">{saving ? "Sending..." : row.status === "responded" ? "Update my answer" : "Send my answer"}</Text>
                </Pressable>
              </>
            ) : row.driver_statement ? (
              <View className="mt-2 rounded-xl border border-slate-200 bg-white p-4">
                {row.driver_reasons.length > 0 ? <Text className="mb-1 text-xs font-medium text-slate-500">{row.driver_reasons.join(" · ")}</Text> : null}
                <Text className="text-sm text-slate-800">{row.driver_statement}</Text>
                {myFiles.length > 0 ? <Text className="mt-2 text-xs text-slate-500">{myFiles.length} photo{myFiles.length === 1 ? "" : "s"} attached</Text> : null}
                <Text className="mt-2 text-xs text-slate-400">Sent {ukDateTime(row.driver_responded_at)}</Text>
                {canAnswer(row) && (
                  <Pressable onPress={() => setEditing(true)} className="mt-3 self-start rounded-lg border border-slate-300 px-3 py-1.5">
                    <Text className="text-xs font-medium text-slate-700">Change my answer</Text>
                  </Pressable>
                )}
              </View>
            ) : (
              <Text className="mt-2 text-sm text-slate-500">No answer was given.</Text>
            )}
          </View>
        </KeyboardAwareScrollView>
    </SafeAreaView>
  );
}
