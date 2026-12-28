import * as ImagePicker from "expo-image-picker";
import { bytesOf, looksLikeJpeg } from "@/lib/local-file";
import { supabase } from "@/lib/supabase";

// Customer escalations: Amazon passing on a customer's complaint about one of
// the driver's deliveries. The office reviews each one in the portal and sends
// it here (or it comes on its own after 24 hours); the driver gives their side,
// which the office uses to appeal to Amazon. Amazon's decision then shows here
// too: Removed (won't count) or Stands.
//
// A driver only ever sees their own, and only once sent (RLS). Their answer is
// saved through submit_escalation_response, which allows it only while the
// escalation is with them or before the office has appealed.

export type EscalationStatus = "sent" | "responded" | "appealed" | "closed" | "removed" | "stands";

export type Escalation = {
  id: string;
  defect: string | null;
  description: string | null;
  occurred_on: string | null;
  package_scan: string | null;
  tracking_ids: string[];
  disputable: boolean;
  status: EscalationStatus;
  admin_note: string | null;
  driver_due_at: string | null;
  driver_statement: string | null;
  driver_reasons: string[];
  driver_responded_at: string | null;
  outcome_reason: string | null;
  sent_at: string;
  /** Where Amazon's route says it was delivered, looked up by MiDrive (since 28 Dec 2026). */
  delivery_address: string | null;
  delivered_at: string | null;
};

export type EscalationFile = { id: string; kind: "admin" | "driver"; file_path: string; file_name: string | null; url: string | null };

const COLUMNS =
  "id, defect, description, occurred_on, package_scan, tracking_ids, disputable, status, admin_note, driver_due_at, driver_statement, driver_reasons, driver_responded_at, outcome_reason, sent_at, delivery_address, delivered_at";

/** The quick reasons a driver can tick, on top of writing what happened. */
export const ESCALATION_REASONS = [
  "Customer wasn't home",
  "Followed the delivery instructions",
  "Left in the safe place the app showed",
  "Handed to the customer or a household member",
  "Access problem (gate, building, dog)",
  "Customer asked me to leave it there",
  "I don't remember this delivery",
  "Other",
];

export const MAX_ESCALATION_PHOTOS = 4;

/** Still waiting for the driver's side. */
export const needsAnswer = (e: Pick<Escalation, "status">) => e.status === "sent";
/** The driver can still change what they said. */
export const canAnswer = (e: Pick<Escalation, "status">) => e.status === "sent" || e.status === "responded";

export async function loadEscalations(): Promise<{ rows: Escalation[]; error: string | null }> {
  const { data, error } = await supabase.from("customer_escalations").select(COLUMNS).not("sent_at", "is", null).order("sent_at", { ascending: false }).limit(100);
  return { rows: (data ?? []) as Escalation[], error: error ? error.message : null };
}

export async function loadEscalation(id: string): Promise<{ row: Escalation | null; files: EscalationFile[]; error: string | null }> {
  const [{ data, error }, { data: fileRows }] = await Promise.all([
    supabase.from("customer_escalations").select(COLUMNS).eq("id", id).maybeSingle(),
    supabase.from("customer_escalation_files").select("id, kind, file_path, file_name").eq("escalation_id", id).order("created_at"),
  ]);
  const files = await Promise.all(
    ((fileRows ?? []) as Omit<EscalationFile, "url">[]).map(async (f) => {
      const { data: signed } = await supabase.storage.from("escalation-files").createSignedUrl(f.file_path, 3600);
      return { ...f, url: signed?.signedUrl ?? null };
    })
  );
  return { row: (data as Escalation | null) ?? null, files, error: error ? error.message : null };
}

/** How many are waiting for the driver's side -- the Performance tab's card. */
export async function countNeedingAnswer(): Promise<number> {
  const { count } = await supabase.from("customer_escalations").select("id", { count: "exact", head: true }).eq("status", "sent");
  return count ?? 0;
}

export async function pickEscalationPhotos(fromCamera: boolean, remaining: number): Promise<{ uris: string[]; error: string | null }> {
  const permission = fromCamera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) return { uris: [], error: fromCamera ? "Camera permission is needed." : "Photo library permission is needed." };
  const result = fromCamera
    ? await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.6 })
    : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsMultipleSelection: true, selectionLimit: remaining, quality: 0.6 });
  if (result.canceled) return { uris: [], error: null };
  return { uris: result.assets.map((a) => a.uri), error: null };
}

/** Photos first, then the answer -- so an answer is never saved pointing at photos that didn't make it. */
export async function submitEscalationResponse(id: string, statement: string, reasons: string[], photoUris: string[]): Promise<{ error?: string }> {
  for (const [index, uri] of photoUris.entries()) {
    const bytes = await bytesOf(uri);
    if (!looksLikeJpeg(bytes)) return { error: "One of the photos didn't save properly. Please take it again." };
    const path = `${id}/driver/${Date.now()}-${index}.jpg`;
    const { error: uploadError } = await supabase.storage.from("escalation-files").upload(path, bytes, { contentType: "image/jpeg" });
    if (uploadError) return { error: `A photo didn't upload — ${uploadError.message}.` };
    const { error: rowError } = await supabase.from("customer_escalation_files").insert({ escalation_id: id, kind: "driver", file_path: path, file_name: `Photo ${index + 1}` });
    if (rowError) return { error: `A photo couldn't be recorded — ${rowError.message}.` };
  }

  const { error } = await supabase.rpc("submit_escalation_response", { p_escalation_id: id, p_statement: statement, p_reasons: reasons });
  return error ? { error: error.message } : {};
}
