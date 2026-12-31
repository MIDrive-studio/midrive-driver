import { supabase } from "@/lib/supabase";
import { uploadProofOfAddress, type PickedPhoto } from "@/lib/document-upload";
import type { Driver } from "@/types/driver";

// A driver asking the office to change their bank details or home address
// (the user, 31 Dec 2026). Neither changes straight away: the office approves
// it on the portal (the driver's Financial or Personal Details tab), and until
// then payroll pays -- and the record keeps -- the old details. An address
// needs a photo of a recent letter or bill as proof. One of each may wait at a
// time; a driver can withdraw theirs to send a corrected one.
//
// The database enforces all of this, not just this screen: a driver can't
// overwrite bank details or an address the office already holds
// (guard_driver_bank_self_update, guard_driver_self_update).

export type ChangeStatus = "pending" | "approved" | "rejected" | "cancelled";

export type BankChange = {
  id: string;
  status: ChangeStatus;
  created_at: string;
  review_note: string | null;
  account_name: string;
  sort_code: string;
  account_number: string;
};

export type AddressChange = {
  id: string;
  status: ChangeStatus;
  created_at: string;
  review_note: string | null;
  address_line1: string;
  address_line2: string | null;
  city: string;
  postcode: string;
};

/** The latest bank details request, if any -- waiting, or the last decision. */
export async function latestBankChange(driverId: string): Promise<BankChange | null> {
  const { data } = await supabase
    .from("driver_bank_changes")
    .select("id, status, created_at, review_note, account_name, sort_code, account_number")
    .eq("driver_id", driverId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as BankChange | null) ?? null;
}

export async function latestAddressChange(driverId: string): Promise<AddressChange | null> {
  const { data } = await supabase
    .from("driver_address_changes")
    .select("id, status, created_at, review_note, address_line1, address_line2, city, postcode")
    .eq("driver_id", driverId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as AddressChange | null) ?? null;
}

const digits = (s: string) => s.replace(/\D/g, "");

/** Null when it's fine; otherwise what to fix, in words for the driver. */
export function checkBankForm(form: { accountName: string; sortCode: string; accountNumber: string }): string | null {
  if (form.accountName.trim().length < 3) return "Enter the name of the account holder, as your bank has it.";
  if (digits(form.sortCode).length !== 6) return "The sort code is 6 numbers, like 12-34-56.";
  if (digits(form.accountNumber).length !== 8) return "The account number is 8 numbers.";
  return null;
}

export async function sendBankChange(
  driver: Driver,
  form: { accountName: string; sortCode: string; accountNumber: string; reason: string }
): Promise<string | null> {
  const problem = checkBankForm(form);
  if (problem) return problem;
  if (
    digits(form.sortCode) === digits(driver.bank_sort_code ?? "") &&
    digits(form.accountNumber) === digits(driver.bank_account_number ?? "") &&
    form.accountName.trim() === (driver.bank_account_name ?? "").trim()
  ) {
    return "These are the details already saved -- nothing to change.";
  }
  const { error } = await supabase.from("driver_bank_changes").insert({
    driver_id: driver.id,
    company_id: driver.company_id,
    site_id: driver.site_id,
    account_name: form.accountName.trim(),
    sort_code: digits(form.sortCode),
    account_number: digits(form.accountNumber),
    reason: form.reason.trim() || null,
  });
  if (!error) return null;
  if (error.code === "23505") return "You already have a change waiting for the office. Withdraw it first to send a different one.";
  return error.message;
}

export async function sendAddressChange(
  driver: Driver,
  form: { line1: string; line2: string; city: string; postcode: string },
  proof: PickedPhoto | null
): Promise<string | null> {
  if (!form.line1.trim() || !form.city.trim() || !form.postcode.trim()) return "Fill in the first line of the address, the town or city, and the postcode.";
  if (!/^[A-Z]{1,2}[0-9][A-Z0-9]? ?[0-9][A-Z]{2}$/i.test(form.postcode.trim())) return "That doesn't look like a UK postcode.";
  if (!proof) return "Add a photo of a recent letter or bill showing your name and the new address.";
  if (!driver.site_id) return "Your record has no site yet -- ask the office to change your address.";

  const path = `${driver.company_id}/${driver.id}/address-proof-${Date.now()}.jpg`;
  const uploadError = await uploadProofOfAddress(proof, path);
  if (uploadError) return `The photo didn't upload: ${uploadError}. Try again.`;

  const { error } = await supabase.from("driver_address_changes").insert({
    driver_id: driver.id,
    company_id: driver.company_id,
    site_id: driver.site_id,
    previous_address_line1: driver.address_line1,
    previous_address_line2: driver.address_line2,
    previous_city: driver.city,
    previous_postcode: driver.postcode,
    address_line1: form.line1.trim(),
    address_line2: form.line2.trim() || null,
    city: form.city.trim(),
    postcode: form.postcode.trim().toUpperCase(),
    proof_path: path,
  });
  if (!error) return null;
  if (error.code === "23505") return "You already have an address change waiting for the office. Withdraw it first to send a different one.";
  return error.message;
}

export async function withdrawChange(kind: "bank" | "address", id: string): Promise<string | null> {
  const { error } = await supabase.rpc("cancel_my_detail_change", { p_kind: kind, p_request_id: id });
  return error ? error.message : null;
}
