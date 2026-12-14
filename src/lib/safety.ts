import { addDays } from "./time";

/** Licences and tickets crew commonly hold. `expires` is a hint for the form only. */
export const TICKET_KINDS: Record<string, { label: string; expires: boolean }> = {
  white_card: { label: "White card (general construction induction)", expires: false },
  working_at_heights: { label: "Working at heights", expires: true },
  ewp: { label: "EWP (boom / scissor lift)", expires: true },
  forklift: { label: "Forklift (LF)", expires: true },
  first_aid: { label: "First aid", expires: true },
  asbestos: { label: "Asbestos awareness / removal", expires: true },
  drivers_licence: { label: "Driver's licence", expires: true },
  trade_licence: { label: "QBCC / trade licence", expires: true },
  other: { label: "Other", expires: true },
};

export function ticketLabel(t: { kind: string; name: string | null }) {
  if (t.kind === "other") return t.name || "Other";
  return TICKET_KINDS[t.kind]?.label ?? t.kind;
}

export const EXPIRY_WARNING_DAYS = 30;

/** expired | soon (within 30 days) | ok | none (doesn't expire). */
export function expiryState(expiresOn: string | null, today: string): "expired" | "soon" | "ok" | "none" {
  if (!expiresOn) return "none";
  if (expiresOn < today) return "expired";
  if (expiresOn <= addDays(today, EXPIRY_WARNING_DAYS)) return "soon";
  return "ok";
}

export const INCIDENT_TYPES: Record<string, string> = {
  injury: "Injury",
  near_miss: "Near miss",
  property_damage: "Property damage",
  hazard: "Hazard spotted",
  other: "Other",
};

export const TREATMENTS: Record<string, string> = {
  none: "No treatment",
  first_aid: "First aid on site",
  doctor: "Doctor / medical centre",
  hospital: "Hospital / ambulance",
};
