import "react-native-url-polyfill/auto";
import { AppState } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";
import { configureErrorReporting, configureTokenRefresh, reportingFetch } from "./error-report";

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;

// detectSessionInUrl is off because this app never handles the invite-email
// link itself -- that link is handled entirely by the web app's
// accept-invite page (drivers set their password there), which then tells
// them to open this app and sign in normally. See app/login.tsx.
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
  // Reports failed database and storage requests -- see error-report.ts.
  global: { fetch: reportingFetch },
});

configureErrorReporting(async () => (await supabase.auth.getSession()).data.session?.access_token ?? null);
configureTokenRefresh(async () => (await supabase.auth.refreshSession()).data.session?.access_token ?? null);

// Supabase's own recommendation for React Native: the auto-refresh timer
// keeps running even while the app is backgrounded or the phone is locked,
// where the JS engine is suspended mid-refresh rather than failing cleanly.
// Without this, a driver who locks their phone mid-session can come back to
// every request -- including starting a vehicle check -- queuing behind a
// refresh that never resolved, with nothing on screen to say why. This is
// what a five-minute "Starting..." on the van check button turned out to be.
AppState.addEventListener("change", (state) => {
  if (state === "active") {
    supabase.auth.startAutoRefresh();
  } else {
    supabase.auth.stopAutoRefresh();
  }
});
