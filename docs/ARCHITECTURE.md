# Architecture

How the Meridian Inbound PO Tracker is put together, from email to dashboard.

## System shape

```
┌─────────────┐   push/webhook   ┌──────────────┐
│ Gmail / M365 │ ───────────────▶ │ Ingest worker │──▶ email_messages
└─────────────┘                   └──────┬───────┘
                                         │ atomic tool: extract tracking #s
                                         ▼
                                  ┌──────────────┐
                                  │  Extraction   │──▶ tracking_extractions
                                  │ (regex + LLM) │    (review_queue if low conf.)
                                  └──────┬───────┘
                                         ▼
                                  ┌──────────────┐   atomic tool: ERP PO lookup
                                  │   Matching    │◀────────── purchase_orders
                                  └──────┬───────┘──▶ po_matches ─▶ shipments.po_id
                                         ▼
     UPS / FedEx / USPS APIs ─▶  ┌──────────────┐
     (OAuth2 / API key)          │ Poll scheduler│──▶ scan_events ─▶ status/overlay
       scrape bridge (fallback)  └──────┬───────┘    carrier_poll_log
                                         ▼
                                  ┌──────────────┐
                                  │  Read API     │  (tenant-scoped, RLS)
                                  └──────┬───────┘
                                         ▼
                     <meridian-po-tracker> custom element in the portal
```

## Agent-native tools

Per the PRD, email parsing and PO matching are prompts over **atomic tools**, not
hardcoded pipelines, so behavior tunes per client:

- `inbox.read(mailbox, cursor)` — pull new messages incrementally.
- `extract.tracking(text, ctx)` — the logic in `src/domain/extraction.ts`.
- `carrier.track(carrier, number)` — official API first, scrape bridge as a
  temporary fallback behind the same interface.
- `erp.lookupOpenPO(vendor, poNumber?)` — read-only against the PO file.

The tracker frontend in this repo is the deterministic realization of the tool
outputs: the same extraction, status, and matching functions the tools call, run
over `src/data/demo.ts` so the whole experience works offline.

## Frontend module (this repo)

- **Framework-free.** Vanilla TS renders to a `<meridian-po-tracker>` custom
  element (`src/element.ts`). One JS/CSS bundle drops into any portal; iframe mode
  is a fallback. Auth is a short-lived session token → scoped API (FR-9).
- **Light DOM + namespaced CSS.** All selectors under `.mpt`; design tokens are
  CSS custom properties on the root so a client brand overrides without forking.
- **State + views** (`src/ui/`): `app.ts` owns state and event delegation;
  `summary.ts` and `detail.ts` render; `map.ts` builds the SVG. Linked brushing
  toggles classes directly (no re-render) so animations don't restart.
- **The map** (`src/geo/`): the contiguous-US outline is Albers-projected and
  **baked at build time** from us-atlas TopoJSON into `us-map.generated.ts`. The
  runtime shares the exact projection (`albers.ts`), so a geocoded scan lands on
  the correct coastline. No tile server, no d3 at runtime — works in locked-down
  portals and offline demos (FR-8).

## Non-functional posture

- Capture latency ≤ 15 min p95 (push preferred over polling).
- Status staleness ≤ 60 min in-transit / ≤ 15 min out-for-delivery (poll cadence).
- Dashboard ≤ 2s at 500 active shipments; table virtualizes beyond that.
- Carrier quota management with backoff; degrade to cached data, never hard-fail
  the UI.
- Multi-tenant isolation via Postgres RLS (see [DATA-MODEL.md](DATA-MODEL.md)).

## Build & test

- `vite` builds the demo site and (with `--mode lib`) the embeddable bundle.
- `vitest` covers the domain engine (extraction check digits, status
  normalization, matching cascade).
- `drizzle-kit` generates migrations from `db/schema.ts`; `db/check.mjs` applies
  them to PGlite and asserts RLS isolation.
