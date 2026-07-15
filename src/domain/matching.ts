import type { PurchaseOrder, Vendor } from "./types";

// PO matching (PRD FR-5). Given text pulled from an email plus a corroborating
// sender domain, find the open PO this shipment belongs to. Matching is a
// cascade: exact PO# echoed in the email is gold; when it isn't, fall back to
// vendor + destination signals. Unmatched shipments are never dropped — the
// caller still shows them, and a manual link teaches the matcher.

export interface MatchInput {
  text: string; // subject + body
  senderDomain: string;
  destinationZip?: string;
  shipmentValue?: number;
}

export interface MatchResult {
  po: PurchaseOrder | null;
  confidence: number; // 0..1
  signals: string[];
}

// Distributor POs in the demo look like "CRE-4408817" / "P-based" tokens.
// The pattern is deliberately loose (vendors reformat PO echoes) but anchored
// on a letters-dash-digits or 6–9 digit shape near a "PO" cue.
const PO_TOKEN_RE = /\b([A-Z]{2,4}-?\d{5,8}|\d{6,9})\b/g;
const PO_CUE_RE = /\b(p\.?\s?o\.?|purchase order|your order|order\s?#|ref)\b/i;

const STRONG_CUE_RE = /\b(p\.?\s?o\.?|purchase order)\b/i;

/**
 * Pull candidate PO numbers from email text. Ranking: distributor-shaped POs
 * (an alpha prefix like "CRE-…") outrank bare numbers, then proximity to a PO
 * cue breaks ties. Bare numbers near a weak cue like "Ref" shouldn't beat a
 * clearly-formatted PO elsewhere in the text.
 */
export function extractPoCandidates(text: string): string[] {
  const strong = text.search(STRONG_CUE_RE);
  const cueIndex = strong >= 0 ? strong : text.search(PO_CUE_RE);
  const scored: Array<{ token: string; alpha: number; dist: number }> = [];
  for (const m of text.matchAll(PO_TOKEN_RE)) {
    const token = m[0].toUpperCase();
    const at = m.index ?? 0;
    const alpha = /[A-Z]/.test(token) ? 0 : 1; // alpha-prefixed preferred
    const dist = cueIndex >= 0 ? Math.abs(at - cueIndex) : at;
    scored.push({ token, alpha, dist });
  }
  const seen = new Set<string>();
  return scored
    .sort((a, b) => a.alpha - b.alpha || a.dist - b.dist)
    .map((s) => s.token)
    .filter((t) => (seen.has(t) ? false : (seen.add(t), true)));
}

function normalizePo(po: string): string {
  return po.replace(/[^A-Z0-9]/gi, "").toUpperCase();
}

export function matchPurchaseOrder(
  input: MatchInput,
  openPos: PurchaseOrder[],
  vendors: Vendor[],
): MatchResult {
  const signals: string[] = [];

  // Resolve the vendor from the sender domain first — it narrows the PO set and
  // is itself a matching signal.
  const dom = input.senderDomain.toLowerCase();
  const vendor = vendors.find((v) => dom.endsWith(v.domain.toLowerCase()));
  if (vendor) signals.push(`vendor ${vendor.name} from sender domain`);

  const candidates = extractPoCandidates(input.text).map(normalizePo);

  // 1) Exact PO# echoed in the email (optionally constrained to the vendor).
  for (const cand of candidates) {
    const hit = openPos.find(
      (po) =>
        normalizePo(po.poNumber) === cand &&
        (!vendor || po.vendorId === vendor.id),
    );
    if (hit) {
      signals.unshift(`PO# ${hit.poNumber} echoed in email`);
      return { po: hit, confidence: vendor ? 0.98 : 0.9, signals };
    }
  }

  // 2) No PO# in the email — fall back to vendor + destination tie-breakers.
  if (vendor) {
    const vendorPos = openPos.filter((po) => po.vendorId === vendor.id);

    // Ship-to ZIP narrows to a branch → a single open PO for that branch.
    if (input.destinationZip) {
      const byZip = vendorPos.filter((po) =>
        po.branchId.includes(input.destinationZip!.slice(0, 3)),
      );
      if (byZip.length === 1) {
        signals.push(`ship-to ZIP → branch ${byZip[0].branchId}`);
        return { po: byZip[0], confidence: 0.72, signals };
      }
    }

    // Order value proximity as a last resort.
    if (input.shipmentValue && vendorPos.length) {
      const closest = vendorPos
        .map((po) => ({ po, delta: Math.abs(po.value - input.shipmentValue!) }))
        .sort((a, b) => a.delta - b.delta)[0];
      if (closest && closest.delta / closest.po.value < 0.15) {
        signals.push(`order value ≈ PO value`);
        return { po: closest.po, confidence: 0.55, signals };
      }
    }

    if (vendorPos.length === 1) {
      signals.push("only one open PO for this vendor");
      return { po: vendorPos[0], confidence: 0.5, signals };
    }
  }

  // Unmatched — still surfaced to the user for manual link (FR-5).
  return { po: null, confidence: 0, signals };
}
