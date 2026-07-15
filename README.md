# Meridian Inbound PO Tracker

Portal-embedded shipment-visibility module for wholesale distributors. It ingests
vendor ship-confirmation emails, extracts UPS / FedEx / USPS tracking numbers,
pulls live carrier tracking, matches shipments back to open purchase orders, and
renders everything on a dark, Tenexity-styled dashboard with a live US map — as a
single `<meridian-po-tracker>` custom element that drops into any e-commerce portal.

Demo tenant: **Crestline Supply Co.**, a fictional wholesale HVAC/PVF distributor
with 12 SE-US branches, HQ Chattanooga TN.

> Built on Tenexity's Meridian agent-native architecture: email parsing and PO
> matching are prompts over atomic tools (inbox reader, extractor, carrier
> tracker, ERP lookup), so behavior tunes per client without code changes.

---

## What's in here

| Area | Path | What it is |
|---|---|---|
| **Runnable UI** | `src/ui/`, `src/element.ts` | The tracker: summary dashboard + shipment detail + animated US map, framework-free custom element |
| **Domain engine** | `src/domain/` | Tracking-number extraction (regex + **check-digit validation**), carrier status normalization, PO matching cascade — all pure and unit-tested |
| **US map** | `src/geo/`, `build-assets/gen-map.ts` | Real Albers-projected contiguous-US outline baked at build time from us-atlas TopoJSON. No runtime map dependency |
| **Demo data** | `src/data/demo.ts` | Crestline Supply Co.: 12 branches, 12 vendors, 16 POs, 20 shipments spanning every status, overlay, and edge case |
| **Database** | `db/schema.ts`, `db/migrations/` | Full multi-tenant Postgres schema (Drizzle ORM) + row-level-security isolation. See [docs/DATA-MODEL.md](docs/DATA-MODEL.md) |
| **Docs** | `docs/` | [PRD](docs/PRD.md) · [Architecture](docs/ARCHITECTURE.md) · [Data model](docs/DATA-MODEL.md) · [Visual design notes](docs/VISUAL-IDEAS.md) |

---

## View & interact with it locally

Prereqs: Node 20+ (built and tested on Node 24).

```bash
npm install
npm run dev
```

Open **http://localhost:5178** (it opens automatically). You'll see the module
embedded inside a simulated "CrestlineSupply Portal" chrome.

### Things to try

1. **Scan the KPI strip** — In Transit, Out for Delivery, Delayed (+ exception
   count), Delivered (7d), Avg transit days. Click any KPI to filter the queue.
2. **Hover the map ↔ hover the table** — linked brushing. Hovering a shipment
   in either place highlights its route in both and dims the rest.
3. **Watch the map** — routes draw in and flow (marching-ants) in status color;
   current-position beacons pulse. Amber = delayed, red = exception.
4. **Use "Needs attention"** — the exceptions/delays panel under the map. Click a
   card to jump straight to that shipment.
5. **Filter** — status tabs (In Transit / Delayed / Exception / Unmatched / …) and
   free-text search across PO, vendor, and tracking number.
6. **Open any row** — the detail page has a route map with the last-scan beacon,
   an ETA card (with slip/breach flags), full carrier scan timeline, PO line
   items, and a **Source Email** audit card that highlights the extracted tracking
   number in the original email and shows the extraction confidence and match
   signals. Try an **Unmatched** row (e.g. the `tacocomfort.com` shipment) to see
   the manual-link path.

### Other commands

```bash
npm test           # domain unit tests (extraction, status, matching) — 17 tests
npm run typecheck  # strict tsc, no emit
npm run gen:map    # regenerate the baked US map from build-assets/*.json
npm run build      # production demo build → dist/demo
npm run build -- --mode lib   # library bundle (custom element) → dist/lib
```

---

## Database

The schema is real and validated. To see the DDL:

```bash
npm run db:generate   # regenerate SQL from db/schema.ts via drizzle-kit
npm run db:check      # apply all migrations to in-memory Postgres (PGlite) and
                      # assert tenant row-level-security isolates + fails closed
```

`db:check` output proves isolation: tenant A sees only its rows, tenant B only
its own, and a request with no tenant set sees nothing. Point `DATABASE_URL` at a
Neon/Postgres instance and `npm run db:migrate` to apply for real.

Full walkthrough of the 24 tables, the ingestion→extraction→matching→tracking
data flow, indexes, and the RLS model: **[docs/DATA-MODEL.md](docs/DATA-MODEL.md)**.

---

## How the domain engine works (the interesting part)

- **Extraction** (`src/domain/extraction.ts`): carrier patterns from the PRD, then
  real check-digit validation — the UPS 1Z algorithm (derived and unit-tested
  against UPS's reference number `1Z999AA10123456784`) and GS1/USPS MOD-10.
  Ambiguous bare-digit FedEx formats never stand on pattern alone; they require a
  corroborating signal (carrier name, sender domain, tracking URL) or they're
  dropped. Everything gets a confidence score; low scores route to a review queue.
- **Status** (`src/domain/status.ts`): maps each carrier's raw event vocabulary
  into one canonical taxonomy and derives DELAYED / EXCEPTION / STALLED overlays.
- **Matching** (`src/domain/matching.ts`): PO# echoed in the email is gold;
  otherwise a cascade of vendor-domain → ship-to ZIP → order value → sole-open-PO
  tie-breakers. Unmatched shipments are surfaced, never dropped, and manual links
  feed a learning loop.

These are the functions the Meridian agent tools call; here they run
deterministically over the demo dataset so the whole thing works offline.
