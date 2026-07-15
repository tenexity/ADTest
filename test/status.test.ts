import { describe, expect, it } from "vitest";
import { canonicalizeEvent, deriveOverlay } from "../src/domain/status";

const NOW = new Date("2026-07-15T18:00:00Z");

describe("canonicalizeEvent", () => {
  it("maps carrier vocabularies to the canonical taxonomy", () => {
    expect(canonicalizeEvent("On FedEx vehicle for delivery")).toBe("OUT_FOR_DELIVERY");
    expect(canonicalizeEvent("Delivered – left at dock")).toBe("DELIVERED");
    expect(canonicalizeEvent("Departed facility")).toBe("IN_TRANSIT");
    expect(canonicalizeEvent("Origin scan – picked up")).toBe("PICKED_UP");
    expect(canonicalizeEvent("Shipment information sent to FedEx")).toBe("LABEL_CREATED");
  });
});

describe("deriveOverlay", () => {
  const base = {
    status: "IN_TRANSIT" as const,
    explicitException: false,
    originalEta: "2026-07-16",
    lastScanAt: "2026-07-15T12:00:00Z",
    now: NOW,
  };

  it("flags DELAYED when current ETA passes the PO promise date", () => {
    expect(
      deriveOverlay({ ...base, currentEta: "2026-07-18", promiseDate: "2026-07-16" }),
    ).toBe("DELAYED");
  });

  it("flags EXCEPTION explicitly regardless of timing", () => {
    expect(
      deriveOverlay({ ...base, explicitException: true, currentEta: "2026-07-16", promiseDate: "2026-07-20" }),
    ).toBe("EXCEPTION");
  });

  it("flags STALLED when no scan in >36h while in transit", () => {
    expect(
      deriveOverlay({ ...base, currentEta: "2026-07-16", promiseDate: "2026-07-20", lastScanAt: "2026-07-13T12:00:00Z" }),
    ).toBe("STALLED");
  });

  it("returns null for an on-time in-transit shipment", () => {
    expect(
      deriveOverlay({ ...base, currentEta: "2026-07-16", promiseDate: "2026-07-20" }),
    ).toBeNull();
  });

  it("never overlays a delivered shipment", () => {
    expect(
      deriveOverlay({ ...base, status: "DELIVERED", currentEta: "2026-07-30", promiseDate: "2026-07-16" }),
    ).toBeNull();
  });
});
