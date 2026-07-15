import type { Carrier } from "./types";

// Tracking-number extraction (PRD FR-2).
//
// Strategy: pattern-match candidates, validate structure with carrier check
// digits where they exist, then score confidence using corroboration signals
// (carrier name in the text, sender domain, a carrier tracking URL). Bare-digit
// formats (FedEx 12/15) never stand on pattern alone — they require a
// corroborating signal, because they collide with invoice and order numbers.

export interface Corroboration {
  senderDomain?: string;
  bodyText: string; // full text we scanned (subject + body), used for context signals
}

export interface Candidate {
  trackingNumber: string;
  carrier: Carrier;
  checkDigitValid: boolean | null; // null => no check-digit algorithm for this format
  confidence: number; // 0..1
  signals: string[];
  needsReview: boolean;
}

export const REVIEW_THRESHOLD = 0.6;

// ---- Patterns (PRD FR-2 table) -------------------------------------------

const UPS_RE = /\b1Z[A-Z0-9]{16}\b/gi;
const FEDEX_GROUND_SSCC_RE = /\b96\d{20}\b/g; // 22-digit GS1 SSCC
const FEDEX_GROUND_15_RE = /\b\d{15}\b/g;
const FEDEX_EXPRESS_12_RE = /\b\d{12}\b/g;
const USPS_IMPB_RE = /\b9[2-5]\d{18,24}\b/g; // 20–26 digits beginning 92–95
const USPS_INTL_RE = /\b[A-Z]{2}\d{9}US\b/gi;

// Domains that corroborate a carrier even without the name appearing in text.
const CARRIER_DOMAINS: Record<string, Carrier> = {
  "ups.com": "UPS",
  "fedex.com": "FEDEX",
  "usps.com": "USPS",
};

// ---- Check digits --------------------------------------------------------

/** UPS 1Z check digit (derived & tested against 1Z999AA10123456784 → 4). */
export function validateUps(tn: string): boolean {
  const m = /^1Z([A-Z0-9]{16})$/i.exec(tn);
  if (!m) return false;
  const body = m[1].toUpperCase();
  const payload = body.slice(0, 15);
  const check = Number(body[15]);
  if (Number.isNaN(check)) return false;
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    const ch = payload[i];
    const v = /[0-9]/.test(ch) ? Number(ch) : ((ch.charCodeAt(0) - 64) + 1) % 10;
    sum += i % 2 === 1 ? v * 2 : v; // even 1-based positions doubled
  }
  return (10 - (sum % 10)) % 10 === check;
}

/** GS1 / USPS standard MOD-10 check digit over all-but-last digit. */
export function validateMod10(digits: string): boolean {
  if (!/^\d+$/.test(digits) || digits.length < 2) return false;
  const check = Number(digits[digits.length - 1]);
  const body = digits.slice(0, -1);
  let sum = 0;
  // Weight 3,1 alternating from the rightmost body digit.
  for (let i = 0; i < body.length; i++) {
    const d = Number(body[body.length - 1 - i]);
    sum += i % 2 === 0 ? d * 3 : d;
  }
  return (10 - (sum % 10)) % 10 === check;
}

// ---- Scoring -------------------------------------------------------------

function contextSignals(carrier: Carrier, ctx: Corroboration): string[] {
  const out: string[] = [];
  const text = ctx.bodyText.toLowerCase();
  const nameHit =
    (carrier === "UPS" && /\bups\b/.test(text)) ||
    (carrier === "FEDEX" && /fedex/.test(text)) ||
    (carrier === "USPS" && /\busps\b|postal service/.test(text));
  if (nameHit) out.push("carrier name in email");

  if (ctx.senderDomain) {
    const dom = ctx.senderDomain.toLowerCase();
    for (const [d, c] of Object.entries(CARRIER_DOMAINS)) {
      if (dom.endsWith(d) && c === carrier) out.push(`sender domain ${d}`);
    }
  }
  const urlHit =
    (carrier === "UPS" && /ups\.com\/track/.test(text)) ||
    (carrier === "FEDEX" && /fedex\.com\/.*trk/.test(text)) ||
    (carrier === "USPS" && /tools\.usps\.com/.test(text));
  if (urlHit) out.push("carrier tracking URL");
  return out;
}

function scoreCandidate(
  checkValid: boolean | null,
  ambiguousFormat: boolean,
  signals: string[],
): number {
  let c = ambiguousFormat ? 0.25 : 0.55; // structured formats start higher
  if (checkValid === true) c += 0.3;
  if (checkValid === false) c -= 0.35;
  c += Math.min(signals.length, 3) * 0.12;
  return Math.max(0, Math.min(1, c));
}

// ---- Public API ----------------------------------------------------------

/**
 * Extract every distinct tracking number from an email's text.
 * De-duplicates on (carrier, number). Ambiguous bare-digit candidates with no
 * corroboration are dropped entirely (they'd be noise); borderline ones are
 * kept but flagged needsReview.
 */
export function extractTrackingNumbers(ctx: Corroboration): Candidate[] {
  const found = new Map<string, Candidate>();
  const text = ctx.bodyText;

  const add = (
    carrier: Carrier,
    tn: string,
    checkValid: boolean | null,
    ambiguous: boolean,
  ) => {
    const key = `${carrier}:${tn.toUpperCase()}`;
    const signals = contextSignals(carrier, ctx);
    const confidence = scoreCandidate(checkValid, ambiguous, signals);
    // Ambiguous formats with zero corroboration are not tracking numbers.
    if (ambiguous && signals.length === 0 && checkValid !== true) return;
    const cand: Candidate = {
      trackingNumber: tn.toUpperCase(),
      carrier,
      checkDigitValid: checkValid,
      confidence,
      signals,
      needsReview: confidence < REVIEW_THRESHOLD,
    };
    const prev = found.get(key);
    if (!prev || cand.confidence > prev.confidence) found.set(key, cand);
  };

  for (const m of text.matchAll(UPS_RE)) add("UPS", m[0], validateUps(m[0]), false);
  for (const m of text.matchAll(USPS_INTL_RE)) add("USPS", m[0], null, false);
  for (const m of text.matchAll(USPS_IMPB_RE)) add("USPS", m[0], validateMod10(m[0]), false);
  for (const m of text.matchAll(FEDEX_GROUND_SSCC_RE))
    add("FEDEX", m[0], validateMod10(m[0]), false);

  // Bare-digit FedEx formats: only surface with corroboration.
  const claimed = new Set([...found.keys()].map((k) => k.split(":")[1]));
  for (const m of text.matchAll(FEDEX_GROUND_15_RE)) {
    if (!claimed.has(m[0])) add("FEDEX", m[0], null, true);
  }
  for (const m of text.matchAll(FEDEX_EXPRESS_12_RE)) {
    if (!claimed.has(m[0])) add("FEDEX", m[0], null, true);
  }

  return [...found.values()].sort((a, b) => b.confidence - a.confidence);
}
