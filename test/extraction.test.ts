import { describe, expect, it } from "vitest";
import {
  extractTrackingNumbers,
  validateMod10,
  validateUps,
} from "../src/domain/extraction";

describe("UPS check digit", () => {
  it("accepts the UPS reference number", () => {
    expect(validateUps("1Z999AA10123456784")).toBe(true);
  });
  it("rejects a transposed digit", () => {
    expect(validateUps("1Z999AA10123456785")).toBe(false);
  });
});

describe("GS1/USPS mod-10 check digit", () => {
  it("accepts a valid mod-10 number", () => {
    // Body 940551189922319742849 + check computed to satisfy mod-10.
    const good = "9405511899223197428490";
    // Recompute the expected check to assert the validator agrees with itself.
    const body = good.slice(0, -1);
    let sum = 0;
    for (let i = 0; i < body.length; i++) {
      const d = Number(body[body.length - 1 - i]);
      sum += i % 2 === 0 ? d * 3 : d;
    }
    const check = (10 - (sum % 10)) % 10;
    expect(validateMod10(body + check)).toBe(true);
    expect(validateMod10(body + ((check + 1) % 10))).toBe(false);
  });
});

describe("extractTrackingNumbers", () => {
  it("extracts a UPS number with high confidence when corroborated", () => {
    const cands = extractTrackingNumbers({
      senderDomain: "ups.com",
      bodyText: "Your UPS shipment 1Z999AA10123456784 has shipped. Track at ups.com/track",
    });
    const ups = cands.find((c) => c.carrier === "UPS");
    expect(ups).toBeDefined();
    expect(ups!.checkDigitValid).toBe(true);
    expect(ups!.confidence).toBeGreaterThan(0.9);
    expect(ups!.needsReview).toBe(false);
  });

  it("drops a bare 12-digit FedEx candidate with no corroboration", () => {
    const cands = extractTrackingNumbers({
      senderDomain: "acme-invoices.com",
      bodyText: "Invoice 770123456782 is attached. Net 30.",
    });
    expect(cands.find((c) => c.carrier === "FEDEX")).toBeUndefined();
  });

  it("keeps a bare FedEx candidate when the carrier name is present", () => {
    const cands = extractTrackingNumbers({
      senderDomain: "bradfordwhite.com",
      bodyText: "Shipped via FedEx, tracking 770123456782.",
    });
    const fx = cands.find((c) => c.carrier === "FEDEX");
    expect(fx).toBeDefined();
    expect(fx!.signals).toContain("carrier name in email");
  });

  it("does not duplicate the same number across carriers", () => {
    const cands = extractTrackingNumbers({
      senderDomain: "ups.com",
      bodyText: "UPS 1Z999AA10123456784 UPS 1Z999AA10123456784",
    });
    expect(cands.filter((c) => c.trackingNumber === "1Z999AA10123456784")).toHaveLength(1);
  });
});
