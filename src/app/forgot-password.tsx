import { useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Pressable, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { supabase } from "@/lib/supabase";

// Requesting a reset link. Setting the new password itself does not happen
// here -- it happens on a web page (midrive-v2's /reset-password, built the
// same way account setup already is), because that is the only place that
// can catch the Supabase recovery link Apple and Google's mail scanners
// won't burn before the driver ever sees it. This screen's only job is to
// ask for the email and fire the request; see lib/supabase.ts for why this
// app never tries to catch the link itself.
//
// The request goes to the portal (/api/auth/forgot-password, for: "driver"),
// which sends the email itself. Until 28 Dec 2026 it went straight to
// Supabase, whose mailer is rate limited and whose refusals this screen threw
// away -- a driver was told "we've sent a link" when nothing had gone. The
// portal also records a request for an address no login uses, so the office
// can see who is stuck. Supabase is only the fallback if the portal can't be
// reached.

const PORTAL = process.env.EXPO_PUBLIC_PORTAL_URL?.replace(/\/$/, "") ?? "https://midrive-v2.vercel.app";

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit = email.trim().length > 0 && !submitting;

  async function handleSend() {
    const trimmedEmail = email.trim();
    if (!trimmedEmail) return;

    setSubmitting(true);
    setError(null);

    // Whether this email has an account is not told apart: that is not
    // something to reveal to whoever is standing at the login screen. A
    // malformed address, or MiDrive being unable to send mail at all, is.
    try {
      const response = await fetch(`${PORTAL}/api/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmedEmail, for: "driver" }),
      });
      if (response.ok) {
        setSent(true);
      } else {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? "We couldn't send the link just now. Please try again in a minute.");
      }
    } catch {
      // Portal unreachable: fall back to Supabase's own reset email.
      const { error: fallbackError } = await supabase.auth.resetPasswordForEmail(trimmedEmail, {
        redirectTo: `${PORTAL}/reset-password`,
      });
      if (fallbackError) {
        setError(
          fallbackError.status === 429
            ? "Too many reset requests just now. Please wait a few minutes and try again."
            : "We couldn't send the link. Check your internet connection and try again."
        );
      } else {
        setSent(true);
      }
    }

    setSubmitting(false);
  }

  return (
    <View className="flex-1 items-center justify-center bg-slate-900 p-4">
      <View className="w-full max-w-sm">
        <View className="mb-8 items-center">
          <View className="mb-4 h-16 w-16 items-center justify-center rounded-2xl bg-amber-500">
            <Feather name="key" size={28} color="white" />
          </View>
          <Text className="text-2xl font-bold text-white">Forgot password?</Text>
          <Text className="mt-1 text-center text-sm text-slate-400">
            Enter the email on your account and we&apos;ll send you a link to reset it.
          </Text>
        </View>

        <KeyboardAvoidingView behavior="padding">
          <View className="rounded-2xl bg-white p-6 shadow-2xl">
            {sent ? (
              <View>
                <Text className="text-sm leading-5 text-slate-700">
                  If an account exists for that email, we&apos;ve sent a link to reset your password. Check your
                  inbox, open it on this phone, and follow the instructions there.
                </Text>
                <Text className="mt-3 text-sm leading-5 text-slate-500">
                  Nothing after a few minutes? Check your junk or spam folder, and make sure this is the email your office
                  has for you. If it still doesn&apos;t arrive, ask your office to check the email address they have for you.
                </Text>

                <Pressable
                  onPress={() => router.replace("/login")}
                  className="mt-5 h-11 items-center justify-center rounded-lg bg-slate-900"
                >
                  <Text className="text-base font-semibold text-white">Back to sign in</Text>
                </Pressable>
              </View>
            ) : (
              <View>
                {error && (
                  <View className="mb-4 rounded-lg bg-red-50 px-4 py-3">
                    <Text className="text-sm text-red-700">{error}</Text>
                  </View>
                )}

                <Text className="mb-1 text-sm font-medium text-slate-700">Email</Text>
                <TextInput
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="email"
                  textContentType="emailAddress"
                  keyboardType="email-address"
                  placeholder="you@example.com"
                  returnKeyType="go"
                  onSubmitEditing={handleSend}
                  editable={!submitting}
                  className="mb-6 rounded-lg border border-slate-300 bg-white px-4 py-3 text-slate-900"
                />

                <Pressable
                  onPress={handleSend}
                  disabled={!canSubmit}
                  className="h-11 items-center justify-center rounded-lg bg-slate-900 disabled:opacity-50"
                >
                  {submitting ? <ActivityIndicator color="white" /> : <Text className="text-base font-semibold text-white">Send reset link</Text>}
                </Pressable>

                <Pressable onPress={() => router.replace("/login")} hitSlop={8} className="mt-4 items-center">
                  <Text className="text-sm font-medium text-slate-500">Back to sign in</Text>
                </Pressable>
              </View>
            )}
          </View>
        </KeyboardAvoidingView>
      </View>
    </View>
  );
}
