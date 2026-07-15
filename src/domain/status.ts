import type { CanonicalStatus, StatusOverlay } from "./types";

// Canonical status taxonomy (PRD FR-4) and the mapping from each carrier's
// raw event vocabulary into it. Adding a new carrier = extending these maps.

export const STATUS_ORDER: CanonicalStatus[] = [
  "LABEL_CREATED",
  "PICKED_UP",
  "IN_TRANSIT",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

export function statusRank(s: CanonicalStatus): number {
  return STATUS_ORDER.indexOf(s);
}

export interface StatusStyle {
  label: string;
  color: string; // chip/route color
  glow: string; // rgba for map beacons
}

export const STATUS_STYLE: Record<CanonicalStatus, StatusStyle> = {
  LABEL_CREATED: { label: "Label Created", color: "#6B7280", glow: "rgba(107,114,128,0.55)" },
  PICKED_UP: { label: "Picked Up", color: "#94A3B8", glow: "rgba(148,163,184,0.6)" },
  IN_TRANSIT: { label: "In Transit", color: "#1A7BFF", glow: "rgba(26,123,255,0.65)" },
  OUT_FOR_DELIVERY: { label: "Out for Delivery", color: "#22C55E", glow: "rgba(34,197,94,0.65)" },
  DELIVERED: { label: "Delivered", color: "#64748B", glow: "rgba(100,116,139,0.5)" },
};

export const OVERLAY_STYLE: Record<Exclude<StatusOverlay, null>, StatusStyle> = {
  DELAYED: { label: "Delayed", color: "#F59E0B", glow: "rgba(245,158,11,0.7)" },
  EXCEPTION: { label: "Exception", color: "#EF4444", glow: "rgba(239,68,68,0.7)" },
  STALLED: { label: "Stalled", color: "#F59E0B", glow: "rgba(245,158,11,0.6)" },
};

/** Effective color: overlay wins over base status (delays/exceptions shout). */
export function effectiveStyle(status: CanonicalStatus, overlay: StatusOverlay): StatusStyle {
  if (overlay) return OVERLAY_STYLE[overlay];
  return STATUS_STYLE[status];
}

// ---- Carrier raw-event → canonical mapping -------------------------------

// Keyword rules applied in order; first match wins. Real carrier feeds use
// event type codes too (e.g. FedEx "OD" = out for delivery); this keyword layer
// is the human-readable fallback and what the demo scan strings exercise.
const RULES: Array<{ re: RegExp; status: CanonicalStatus }> = [
  { re: /delivered|left at|received by/i, status: "DELIVERED" },
  { re: /out for delivery|vehicle for delivery/i, status: "OUT_FOR_DELIVERY" },
  { re: /label created|shipment information sent|order processed|billing information received/i, status: "LABEL_CREATED" },
  { re: /picked up|pickup|origin scan|received by carrier|dropped off/i, status: "PICKED_UP" },
  { re: /in transit|departed|arrived|on the way|processed through|at facility|in-network/i, status: "IN_TRANSIT" },
];

export function canonicalizeEvent(raw: string): CanonicalStatus | "SCAN" {
  for (const rule of RULES) if (rule.re.test(raw)) return rule.status;
  return "SCAN";
}

const STALL_HOURS = 36; // no scan in >36h while in transit (PRD FR-4)

/**
 * Derive the overlay from timing. Exceptions are set by the carrier feed
 * directly; this computes DELAYED (ETA past promise) and STALLED (gone quiet).
 */
export function deriveOverlay(args: {
  status: CanonicalStatus;
  explicitException: boolean;
  currentEta: string;
  promiseDate: string | null;
  originalEta: string;
  lastScanAt: string | null;
  now: Date;
}): StatusOverlay {
  if (args.explicitException) return "EXCEPTION";
  if (args.status === "DELIVERED") return null;

  const cur = new Date(args.currentEta).getTime();
  const orig = new Date(args.originalEta).getTime();
  const promise = args.promiseDate ? new Date(args.promiseDate).getTime() : null;

  // Promise-date breach is the louder flag (PRD open-question #3 → both).
  if (promise !== null && cur > promise) return "DELAYED";
  if (cur > orig) return "DELAYED";

  if (args.lastScanAt && args.status !== "OUT_FOR_DELIVERY") {
    const hrs = (args.now.getTime() - new Date(args.lastScanAt).getTime()) / 3.6e6;
    if (hrs > STALL_HOURS) return "STALLED";
  }
  return null;
}
