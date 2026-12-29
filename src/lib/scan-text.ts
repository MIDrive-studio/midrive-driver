// Amazon's package scan, as it comes in the escalation email, in one readable
// form. The same scan arrives spelt several ways -- "DELIVERED-DELIVERED_TO_
// BEHIND_WHEELIE_BIN", "Delivered - Delivered To Behind Wheelie Bin",
// "DELIVERED_TO_DOORSTEP" -- and the all-caps one has no spaces, so it
// couldn't wrap and ran into the next column of the escalation (the user,
// 29 Dec 2026). All become "Delivered to behind wheelie bin".
// Copied, word for word, from midrive-v2/lib/escalations/scanText.ts.

export function readableScan(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return null;
  const parts = raw
    .replace(/_/g, " ")
    .split(/\s*-\s*/)
    .map((p) => p.replace(/\s+/g, " ").trim().toLowerCase())
    .filter(Boolean);
  // "delivered - delivered to doorstep": the status repeated in front of the detail.
  const kept = parts.filter((p, i) => !(i < parts.length - 1 && parts[i + 1].startsWith(p)));
  const text = kept.join(" – ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
