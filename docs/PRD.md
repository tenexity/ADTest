# PRD: Inbound PO Tracker

**Product:** Meridian Inbound PO Tracker (portal-embedded module)
**Author:** Nick Pericle, Tenexity Inc.
**Status:** Draft v1.0 · **Date:** July 15, 2026
**Demo persona:** Crestline Supply Co. (fictional wholesale HVAC/PVF/industrial distributor, 12 SE-US branches, HQ Chattanooga TN)

---

## 1. Overview

Distributors receive dozens to hundreds of vendor ship-confirmation emails per day
("Your order has shipped," ASN notices, packing-slip PDFs). Today, purchasing
agents and inside-sales reps manually copy tracking numbers out of inboxes, paste
them into carrier sites one at a time, and answer "where's my stuff?" calls with
stale information.

The Inbound PO Tracker automatically ingests those emails, extracts UPS, FedEx,
and USPS tracking numbers, pulls live tracking data from the carriers, matches
shipments back to open purchase orders in the ERP, and presents everything in a
visual dashboard embedded directly inside the distributor's e-commerce portal.
Every shipment shows origin, destination, approximate current location on a map,
and a live ETA.

Built on Tenexity's Meridian agent-native architecture: email parsing and PO
matching are prompts against atomic tools (inbox reader, regex extractor, carrier
tracker, ERP PO lookup) rather than hardcoded pipelines, so behavior can be tuned
per client without code changes.

## 2. Problem statement

1. **Tracking data is trapped in email.** The tracking number exists but nobody
   sees it until a customer or branch asks.
2. **Status checks are manual and repetitive.** At 50+ inbound shipments per
   branch per week, this is hours of low-value work.
3. **No inbound visibility at the branch or customer level.** Branch managers
   can't see what's arriving tomorrow; counter/inside sales can't tell a
   contractor when backordered material lands.
4. **Delays surface too late.** A weather hold is invisible until the delivery
   date passes; proactive re-sourcing or customer comms never happen.

## 3. Goals

- **G1:** Capture ≥ 95% of parcel tracking numbers arriving via vendor email with
  zero manual entry.
- **G2:** Match ≥ 90% of captured shipments to an open PO automatically.
- **G3:** Reduce "where is my PO" lookup from ~3 minutes to < 10 seconds.
- **G4:** Surface delay exceptions within 30 minutes of the carrier publishing them.
- **G5:** Ship as an embeddable module that drops into any distributor portal with
  Tenexity styling and white-labels per client.

### Non-goals (v1)

- LTL / freight carrier tracking (Phase 3 — PRO numbers & carrier APIs differ).
- Outbound customer shipment tracking (separate module, shared tracking service).
- EDI 856 ASN ingestion (Phase 2 — email is the wedge; every vendor sends it).
- ERP write-back (v1 is read-only against the PO file).

## 4. Users

| Persona | Need |
|---|---|
| Purchasing agent (primary) | See every inbound shipment across vendors in one place; catch delays; stop babysitting the inbox. |
| Branch / operations manager | Know what's hitting the dock today and tomorrow; plan receiving labor. |
| Inside sales / counter | Answer "when does my backorder land?" while the customer is on the phone. |
| Customer (Phase 2 toggle) | Self-serve status on material tied to their sales order. |

## 5. User stories

1. When Victaulic emails a ship confirmation, the shipment appears within 15 min
   with carrier, tracking number, and matched PO — no action from the agent.
2. The summary page shows counts of in transit / out for delivery / delayed /
   delivered, filterable to exceptions.
3. Any shipment opens to a map with ship-from, destination, and approximate
   current position, plus the carrier's committed delivery time.
4. Search by PO, vendor, or tracking number → live status in one click.
5. When a shipment's ETA slips past the PO promise date, it's flagged Delayed and
   rises to the top.
6. A portal admin embeds the tracker and it inherits nav and brand without iframe
   jank.

## 6. Functional requirements

### FR-1 Email ingestion
Connect to monitored mailboxes (Gmail API / Microsoft Graph) with read scope;
poll or subscribe (push preferred) with a 15-min capture SLA; process HTML/plain
body, subject, and attachments (PDF text + OCR fallback); idempotent by message
id; retain a link to the source email on every shipment.

### FR-2 Tracking number extraction
Pattern-match first, then an LLM pass for context. Carrier patterns (v1):

| Carrier | Format | Pattern (illustrative) |
|---|---|---|
| UPS | `1Z` + 6 shipper + 2 service + 8 package (18 chars) | `\b1Z[A-Z0-9]{16}\b` |
| FedEx Express | 12 digits | `\b\d{12}\b` + FedEx context |
| FedEx Ground | 15 digits, or 20/22-digit SSCC beginning `96` | `\b\d{15}\b`, `\b96\d{20}\b` |
| USPS | 20–22 digits beginning `92`–`95` | `\b9[2-5]\d{18,24}\b` |
| USPS intl | 2 letters + 9 digits + `US` | `\b[A-Z]{2}\d{9}US\b` |

Bare-digit formats require a corroborating signal (carrier name, sender domain,
tracking URL, or successful API validation). Validate UPS/FedEx with check digits.
Multiple numbers in one email → one shipment group with N packages. Store a
per-shipment confidence; below-threshold extractions go to a review queue.

### FR-3 Carrier data acquisition
Primary: official APIs (UPS Track OAuth2, FedEx Track, USPS Tracking v3). Fallback:
page scrape behind the same interface, rate-limited, treated as a temporary
bridge. Refresh: active 30–60 min, out-for-delivery 15 min, delivered stops.
Geocode scan city/state via a cached hub table (~95%) + geocoder for the tail.

### FR-4 Normalization & status model
Canonical: `LABEL_CREATED → PICKED_UP → IN_TRANSIT → OUT_FOR_DELIVERY → DELIVERED`.
Overlays: `DELAYED` (carrier delay or ETA past commitment), `EXCEPTION` (address/
damage/return), `STALLED` (no scan > 36h in transit). Store canonical + raw
status, original/current ETA, PO promise date, and the full ordered scan list.

### FR-5 PO matching
Parse PO candidates from subject/body; match the ERP open-PO file on PO# + vendor.
Tie-breakers: sender domain → vendor master, ship-to ZIP → branch, order value /
line refs. Unmatched shipments still appear ("Unmatched"); manual links teach the
matcher. Matched shipments show PO lines and promise date.

### FR-6 Summary page
KPI strip (In Transit, Out for Delivery, Delayed, Delivered 7d, Avg transit days);
network map of active shipments into branches with current position; sortable
shipment table (delayed pinned); filters + free-text search.

### FR-7 Shipment detail
Header (PO, vendor, status, carrier, copyable tracking, carrier link); route map
with origin/destination/approximate current position; ETA card (committed vs.
slipped); shipment facts; scan-event timeline; PO line items; **source email card**
with the tracking number highlighted and extraction confidence.

### FR-8 Map
Contiguous-US SVG rendered client-side, no tile dependency; curved arc route;
current position at last scan (labeled "last scan," explicitly approximate); shared
projection between network and single-route views.

### FR-9 Portal embedding
Self-contained module exposing `<meridian-po-tracker>`; iframe fallback with
postMessage auth; session token → scoped API; namespaced styles with CSS custom
properties for brand overrides; responsive to ≥ 360px, list-first on tiny screens.

### FR-10 Notifications (Phase 2)
Digest email / Slack / Teams (morning "arriving today", immediate DELAYED/
EXCEPTION alerts); per-user PO watch list.

## 7. Data model (core entities)

Shipment, ScanEvent, PurchaseOrder (ERP read model), EmailSource. See
[DATA-MODEL.md](DATA-MODEL.md) for the implemented schema.

## 8. Non-functional requirements

Capture ≤ 15 min p95; staleness ≤ 60 min (in-transit) / ≤ 15 min (OFD); dashboard
≤ 2s at 500 shipments; per-tenant isolation and carrier credentials; full audit
trail; quota management with backoff; governance/Ignition registration.

## 9. Success metrics

Extraction ≥ 95%; auto-match ≥ 90% (corrections trending down); WAU ≥ 80% of seats
by day 60; median lookup < 10s; ≥ 50% of delays acknowledged before original ETA.

## 10. Design (Tenexity system)

Page `#060709`; cards `#1E293B` (radius 12–16); accent Tenexity Blue `#1A7BFF`
(small, frequent); text `#FFFFFF` / `#94A3B8` / `#6B7280`; Georgia Bold titles &
hero numbers, Arial elsewhere; uppercase eyebrows, blue icon circles, dark slate
cards, generous whitespace, no accent underlines. Status: In Transit blue, OFD
green, Delayed amber, Exception red, Delivered muted, Label Created tertiary.
Carrier badges use muted carrier colors as small chips.

## 11. Phasing

- **Phase 1 (wk 1–6):** ingestion (Gmail + M365), UPS/FedEx/USPS extraction + APIs,
  PO matching against Eclipse, summary + detail, portal embed (Tenexity theme),
  demo dataset.
- **Phase 2 (wk 7–12):** notifications, customer-scoped view, EDI 856, second ERP
  (P21), manual-link learning loop.
- **Phase 3:** LTL/freight, receiving-dock integration, outbound sibling module.

## 12. Edge cases & risks

Ambiguous 12/15-digit numbers (corroboration + check digits); multi-carton groups
(least-advanced status); drop-ship to job sites (destination ≠ branch); forwarded
emails (dedupe on carrier+tracking globally); carrier API onboarding lead time
(scrape bridge only if needed); scraping fragility/ToS (temporary bridge); no-PO
emails (Unmatched + manual link); privacy (store only shipment-relevant snippets).

## 13. Open questions

1. First ERP for launch (Eclipse assumed)?
2. v1 internal-only, or customer-scoped view sooner?
3. Delay definition: promise-date breach, ETA slip, or both (recommend both, breach
   louder)?
4. Mailbox strategy: dedicated `shipments@` alias vs. monitoring existing inboxes?
