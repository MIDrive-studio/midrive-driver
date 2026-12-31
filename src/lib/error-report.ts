import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Updates from "expo-updates";

// Error alerts. Anything that goes wrong in the app is sent to the portal's
// /api/errors/report, stored in app_errors, and emailed to MiDrive's admins in
// an hourly digest -- so a bug is known about when it happens, not when a
// driver sends a screenshot.
//
// Caught where everything passes through, not screen by screen:
//   - reportingFetch, given to the Supabase client: every failed database or
//     storage request;
//   - installErrorReporting: failed portal calls (5xx) and crashes.
//
// Never in the way: every failure in here is swallowed and nothing waits on it.
// Shared, file for file, with the Fleet Manager app's src/lib/error-report.ts --
// only SOURCE differs.

const SOURCE = "driver_app";

const PORTAL = process.env.EXPO_PUBLIC_PORTAL_URL?.replace(/\/$/, "") ?? "";
const IS_WEB = Platform.OS === "web";
const ENDPOINT = `${IS_WEB ? "" : PORTAL}/api/errors/report`;

type AppEvent = { source: string; kind: "db" | "api" | "crash"; message: string; page: string; detail?: Record<string, unknown>; appVersion: string };

let getToken: () => Promise<string | null> = async () => null;
let refreshAccessToken: (() => Promise<string | null>) | null = null;

/**
 * How to get a fresh sign-in token when the server says the one sent has
 * expired. The Supabase client only refreshes a token it thinks is expiring,
 * judged by the phone's own clock -- a phone running slow sends one the
 * server has already expired ("JWT expired": Richard Cehaniuc, 29 and 31 Dec
 * 2026, a vehicle-check read and a location update during a shift).
 */
export function configureTokenRefresh(refresh: () => Promise<string | null>) {
  refreshAccessToken = refresh;
}
let currentPage = "";
const queue: AppEvent[] = [];
const sentThisSession = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;
// The un-wrapped fetch, so a failing report can never report itself.
const rawFetch: typeof fetch = globalThis.fetch.bind(globalThis);

const appVersion = (() => {
  const version = Constants.expoConfig?.version ?? "?";
  const update = Updates.updateId ? ` (${Updates.updateId.slice(0, 8)})` : "";
  return `${version}${update}`;
})();

/** Supplies the session token; called once by lib/supabase.ts, which would otherwise be a circular import. */
export function configureErrorReporting(tokenProvider: () => Promise<string | null>) {
  getToken = tokenProvider;
}

/** The screen the user is on, for the report. Set from the root layout. */
export function setErrorReportPage(page: string) {
  currentPage = page;
}

async function flush() {
  timer = null;
  if (queue.length === 0 || (!PORTAL && !IS_WEB)) {
    queue.length = 0;
    return;
  }
  const events = queue.splice(0, queue.length);
  try {
    const token = await getToken();
    // Only signed-in users can report; before sign-in there is nobody to attribute it to.
    if (!token) return;
    await rawFetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ events }),
    });
  } catch {
    // No signal, portal down: the report is dropped, the app carries on.
  }
}

export function reportAppError(event: { kind: AppEvent["kind"]; message: string; detail?: Record<string, unknown> }) {
  try {
    const full: AppEvent = { source: SOURCE, page: currentPage, appVersion, ...event };
    const key = `${full.kind}|${full.message}|${full.page}`;
    if (sentThisSession.has(key)) return;
    sentThisSession.add(key);
    queue.push(full);
    if (!timer) timer = setTimeout(() => void flush(), 3000);
  } catch {
    // Never let reporting break anything.
  }
}

/** A fetch for the Supabase client that reports failed database and storage requests. */
export const reportingFetch: typeof fetch = async (input, init) => {
  let response = await rawFetch(input, init);
  if (response.ok) return response;
  // An expired token: refresh it and send the request once more (see configureTokenRefresh).
  if (response.status === 401 && refreshAccessToken) {
    try {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const body = (await response.clone().json().catch(() => ({}))) as { message?: string };
      if (!url.includes("/auth/") && /JWT expired/i.test(body.message ?? "")) {
        const token = await refreshAccessToken();
        if (token) {
          const headers = new Headers(init?.headers);
          headers.set("Authorization", `Bearer ${token}`);
          response = await rawFetch(input, { ...init, headers });
          if (response.ok) return response;
        }
      }
    } catch {
      // Fall through and report the original failure.
    }
  }
  try {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    // Wrong password, expired session: shown to the user already, not a fault.
    if (url.pathname.startsWith("/auth/")) return response;
    const body = (await response.clone().json().catch(() => ({}))) as { message?: string; code?: string; details?: string; hint?: string; error?: string };
    // .single() with no row (406 / PGRST116) and a page past the end (416) are answers, not faults.
    if (response.status === 406 || response.status === 416 || body.code === "PGRST116") return response;
    // start_shift refusing because a shift is already open: the shift card
    // picks that shift back up ("Carry on with this shift") -- handled, not a fault.
    if (/A shift is already open/.test(body.message ?? "")) return response;
    const rest = url.pathname.match(/^\/rest\/v1\/(rpc\/)?([^/?]+)/);
    const target = rest ? `${rest[1] ? "rpc " : ""}${rest[2]}` : url.pathname.replace(/^\/storage\/v1\/object\/(sign\/|public\/)?/, "storage ").split("/").slice(0, 2).join("/");
    const method = (init?.method ?? "GET").toUpperCase();
    reportAppError({
      kind: "db",
      message: `${method} ${target}: ${body.message ?? body.error ?? `HTTP ${response.status}`}`,
      detail: { status: response.status, code: body.code, details: body.details, hint: body.hint },
    });
  } catch {
    // Never let reporting break the request.
  }
  return response;
};

let installed = false;

/** Failed portal calls and crashes. Call once, from the root layout. */
export function installErrorReporting() {
  if (installed) return;
  installed = true;

  // Portal calls answered with a 5xx. 4xx are the portal explaining a refusal
  // to the user ("that photo is too blurry"), which the screen already shows.
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await rawFetch(input, init);
    try {
      if (response.status >= 500) {
        const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        const isPortal = IS_WEB ? href.startsWith("/api/") || href.includes("/api/") : PORTAL !== "" && href.startsWith(PORTAL);
        if (isPortal && !href.includes("/api/errors/report")) {
          const body = (await response.clone().json().catch(() => ({}))) as { error?: string };
          const path = href.replace(PORTAL, "").split("?")[0];
          reportAppError({ kind: "api", message: `${(init?.method ?? "GET").toUpperCase()} ${path}: ${body.error ?? `HTTP ${response.status}`}`, detail: { status: response.status } });
        }
      }
    } catch {
      // Never let reporting break the request.
    }
    return response;
  }) as typeof fetch;

  const stackOf = (error: unknown) => (error instanceof Error ? error.stack?.split("\n").slice(0, 8).join("\n") : undefined);
  const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

  // React Native: chain onto the existing handler so the red box in
  // development and the crash behaviour in production stay exactly as they were.
  const errorUtils = (globalThis as { ErrorUtils?: { getGlobalHandler: () => (e: unknown, fatal?: boolean) => void; setGlobalHandler: (h: (e: unknown, fatal?: boolean) => void) => void } }).ErrorUtils;
  if (errorUtils) {
    const previous = errorUtils.getGlobalHandler();
    errorUtils.setGlobalHandler((error, fatal) => {
      reportAppError({ kind: "crash", message: `${fatal ? "Fatal: " : ""}${messageOf(error)}`, detail: { stack: stackOf(error) } });
      // A fatal crash closes the app; give the report a moment to leave first.
      if (fatal) void flush();
      previous(error, fatal);
    });
  } else if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("error", (event) => {
      const message = event.error ? messageOf(event.error) : event.message;
      if (!message || message === "Script error." || /ResizeObserver loop/.test(message)) return;
      reportAppError({ kind: "crash", message, detail: { stack: stackOf(event.error) } });
    });
  }
}
