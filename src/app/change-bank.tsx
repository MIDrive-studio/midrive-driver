import { useCallback, useState } from "react";
import { useFocusEffect, useRouter } from "expo-router";
import { ActivityIndicator, Alert, Pressable, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "@/lib/auth-context";
import { KeyboardAwareScrollView } from "@/components/keyboard-aware-scroll-view";
import { latestBankChange, sendBankChange, withdrawChange, type BankChange } from "@/lib/detail-changes";

// Changing bank details (the user, 31 Dec 2026). Sent to the office to
// approve -- see lib/detail-changes.ts. Until then pay goes to the details
// already saved, which is said plainly so nobody expects otherwise.

const sortCodeLabel = (s: string | null) => (s ? s.replace(/\D/g, "").replace(/(\d{2})(\d{2})(\d{2})/, "$1-$2-$3") : "—");
const masked = (s: string | null) => (s ? `••••${s.replace(/\D/g, "").slice(-4)}` : "—");

function Field(props: { label: string; value: string; onChangeText: (v: string) => void; placeholder?: string; numeric?: boolean; maxLength?: number; words?: boolean }) {
  return (
    <View className="mb-4">
      <Text className="mb-1 text-sm font-medium text-slate-700">{props.label}</Text>
      <TextInput
        value={props.value}
        onChangeText={props.onChangeText}
        placeholder={props.placeholder}
        keyboardType={props.numeric ? "number-pad" : "default"}
        autoCapitalize={props.words ? "words" : "none"}
        maxLength={props.maxLength}
        className="rounded-lg border border-slate-300 bg-white px-4 py-3 text-slate-900"
      />
    </View>
  );
}

export default function ChangeBankScreen() {
  const { driver } = useAuth();
  const router = useRouter();
  const [latest, setLatest] = useState<BankChange | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [accountName, setAccountName] = useState("");
  const [sortCode, setSortCode] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!driver) return;
    setLatest(await latestBankChange(driver.id).catch(() => null));
    setLoaded(true);
  }, [driver]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  if (!driver) return null;
  const waiting = latest?.status === "pending" ? latest : null;

  async function send() {
    if (!driver) return;
    setError(null);
    setBusy(true);
    const problem = await sendBankChange(driver, { accountName, sortCode, accountNumber, reason });
    setBusy(false);
    if (problem) {
      setError(problem);
      return;
    }
    setAccountName("");
    setSortCode("");
    setAccountNumber("");
    setReason("");
    await load();
  }

  function withdraw(id: string) {
    Alert.alert("Withdraw this change?", "The office won't see it. You can send a corrected one after.", [
      { text: "Keep it", style: "cancel" },
      {
        text: "Withdraw",
        style: "destructive",
        onPress: async () => {
          const problem = await withdrawChange("bank", id);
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

        <Text className="mb-1 text-2xl font-bold text-slate-900">Change bank details</Text>
        <Text className="mb-5 text-slate-500">
          The office checks and approves a change before it&apos;s used. Until then, your pay goes to the account
          below.
        </Text>

        <View className="mb-5 rounded-xl border border-line bg-white p-4">
          <Text className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Saved now</Text>
          <Text className="text-sm text-slate-700">Name of Account Holder: {driver.bank_account_name || "—"}</Text>
          <Text className="text-sm text-slate-700">Sort Code: {sortCodeLabel(driver.bank_sort_code)}</Text>
          <Text className="text-sm text-slate-700">Account Number: {masked(driver.bank_account_number)}</Text>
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
            <Text className="mt-1 text-sm text-amber-900">
              {waiting.account_name} · {sortCodeLabel(waiting.sort_code)} · {masked(waiting.account_number)}
            </Text>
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
            <Text className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">New details</Text>
            <Field label="Name of Account Holder" value={accountName} onChangeText={setAccountName} placeholder="Your name, as your bank has it" words />
            <Field label="Sort Code" value={sortCode} onChangeText={setSortCode} placeholder="12-34-56" numeric maxLength={8} />
            <Field label="Account Number" value={accountNumber} onChangeText={setAccountNumber} placeholder="8 numbers" numeric maxLength={8} />
            <Field label="Why are you changing it? (optional)" value={reason} onChangeText={setReason} placeholder="e.g. my pay was returned, new bank" />
            <Text className="-mt-2 mb-4 text-xs text-slate-500">
              The name of the account holder is the person or business the account belongs to -- not the bank&apos;s
              name.
            </Text>
            <Pressable onPress={send} disabled={busy} className="mt-1 items-center rounded-lg bg-slate-900 py-3 disabled:opacity-50">
              {busy ? <ActivityIndicator color="white" /> : <Text className="font-semibold text-white">Send to the office</Text>}
            </Pressable>
          </>
        )}
      </KeyboardAwareScrollView>
    </SafeAreaView>
  );
}
