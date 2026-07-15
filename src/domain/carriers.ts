import type { Carrier } from "./types";

export interface CarrierMeta {
  id: Carrier;
  label: string;
  // Muted carrier colors — small chips so the Tenexity palette stays dominant (PRD §10).
  badgeBg: string;
  badgeText: string;
  trackingUrl: (n: string) => string;
}

export const CARRIERS: Record<Carrier, CarrierMeta> = {
  UPS: {
    id: "UPS",
    label: "UPS",
    badgeBg: "#4b2e12",
    badgeText: "#f2b705",
    trackingUrl: (n) => `https://www.ups.com/track?tracknum=${encodeURIComponent(n)}`,
  },
  FEDEX: {
    id: "FEDEX",
    label: "FedEx",
    badgeBg: "#3a1a63",
    badgeText: "#ff6a13",
    trackingUrl: (n) =>
      `https://www.fedex.com/fedextrack/?trknbr=${encodeURIComponent(n)}`,
  },
  USPS: {
    id: "USPS",
    label: "USPS",
    badgeBg: "#13294b",
    badgeText: "#6aa0ff",
    trackingUrl: (n) =>
      `https://tools.usps.com/go/TrackConfirmAction?tLabels=${encodeURIComponent(n)}`,
  },
};
