import { describe, expect, it } from "vitest";
import { extractPoCandidates, matchPurchaseOrder } from "../src/domain/matching";
import { PURCHASE_ORDERS, VENDORS } from "../src/data/demo";

describe("extractPoCandidates", () => {
  it("prefers tokens near a PO cue", () => {
    const cands = extractPoCandidates("Ref 5512399. Your PO CRE-4408817 shipped today.");
    expect(cands[0]).toBe("CRE-4408817");
  });
});

describe("matchPurchaseOrder", () => {
  it("matches on an exact PO# echoed in the email, constrained by vendor domain", () => {
    const res = matchPurchaseOrder(
      { text: "Victaulic order CRE-4408817 has shipped", senderDomain: "victaulic.com" },
      PURCHASE_ORDERS,
      VENDORS,
    );
    expect(res.po?.poNumber).toBe("CRE-4408817");
    expect(res.confidence).toBeGreaterThan(0.95);
    expect(res.signals[0]).toMatch(/CRE-4408817/);
  });

  it("returns unmatched (po=null) when no PO reference and vendor has many open POs", () => {
    const res = matchPurchaseOrder(
      { text: "Your shipment has shipped", senderDomain: "nibco.com" },
      PURCHASE_ORDERS,
      VENDORS,
    );
    // NIBCO has 2 open POs in the demo, no PO# in text, no ZIP/value → unmatched.
    expect(res.po).toBeNull();
  });

  it("falls back to the sole open PO for a vendor", () => {
    const single = PURCHASE_ORDERS.filter((p) => p.vendorId === "ven_uponor");
    const res = matchPurchaseOrder(
      { text: "Uponor shipment notification", senderDomain: "uponor.com" },
      single,
      VENDORS,
    );
    expect(res.po?.vendorId).toBe("ven_uponor");
    expect(res.signals).toContain("only one open PO for this vendor");
  });
});
