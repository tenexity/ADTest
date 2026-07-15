# Data model & database plan

The full plan for what has to exist in the database for the Inbound PO Tracker to
work, why each piece is there, and how it maps to the PRD. Source of truth is
`db/schema.ts` (Drizzle ORM); generated DDL is `db/migrations/0000_init.sql`, and
the tenant-isolation layer is `db/migrations/0001_row_level_security.sql`.

Stack: **PostgreSQL (Neon) + Drizzle ORM**. Validated end-to-end against real
Postgres via PGlite (`npm run db:check`).

---

## 1. Design principles

1. **Multi-tenant, isolated at the row.** Every distributor is a tenant. Every
   business row carries `tenant_id` and is guarded by row-level security (RLS) so
   a query can only ever see one tenant's data. Isolation **fails closed**: no
   tenant context → zero rows (PRD §8).
2. **Everything traces to its source.** A shipment points at the email that
   created it; a status points at the carrier scan that set it; a match points at
   the signals that produced it. This is the audit trail the product's
   trustworthiness depends on (§8, FR-7).
3. **Idempotent ingestion.** Re-delivered, forwarded, or quoted emails must never
   create duplicates. Enforced by unique keys on `(tenant_id, provider_message_id)`,
   `(carrier, tracking_number)`, and `(package_id, event_at, raw_description)`
   (FR-1, §12).
4. **Nothing is silently dropped.** Low-confidence extractions and unmatched
   shipments land in a review queue and stay visible; manual corrections are
   captured and feed a learning loop (FR-2, FR-5).
5. **Secrets by reference.** Carrier and mailbox credentials store a pointer into
   a secret manager (`credential_ref`), never the secret itself.

---

## 2. The 24 tables, by area

### Tenancy & org
| Table | Purpose | Key columns |
|---|---|---|
| `tenants` | One row per distributor | `slug` (unique), `erp`, `timezone`, `theme` (white-label CSS overrides) |
| `branches` | Physical branches, geocoded | `(tenant_id, code)` unique, `lat/lon`, `zip` |
| `users` | Portal users | `role` (purchasing / branch mgr / inside sales / customer / admin) |
| `user_branches` | Which branches a user can see | composite PK |

### Vendors
| Table | Purpose |
|---|---|
| `vendors` | Vendor master, linked to the ERP vendor id |
| `vendor_domains` | Many sender domains → one vendor (a matching signal) |
| `vendor_origins` | Vendor DCs / ship-from locations, geocoded |

### Purchase orders (read model from ERP)
| Table | Purpose | Notes |
|---|---|---|
| `purchase_orders` | Open POs synced read-only from Eclipse / P21 / SX.e | Unique `(tenant_id, erp_po_number, vendor_id)`; indexed for open-by-branch lookups |
| `po_lines` | Line items (item, description, qty, unit) | For the detail page and delay comparison |
| `erp_sync_runs` | Bookkeeping for each ERP pull | rows upserted, status, error |

### Email ingestion (FR-1)
| Table | Purpose | Notes |
|---|---|---|
| `carrier_accounts` | Per-tenant carrier API creds | `auth_type` (OAuth2 / API key / scrape bridge), `credential_ref`, quota |
| `mailboxes` | Monitored inboxes | `sync_cursor` = Gmail historyId / Graph deltaToken for incremental sync |
| `email_messages` | One row per ingested email | **Unique `(tenant_id, provider_message_id)`** = idempotency. Stores only the shipment-relevant `snippet`, not the full body (privacy, §12); raw MIME lives encrypted in object store via `raw_object_ref` |
| `email_attachments` | Packing-slip / ASN PDFs | `extracted_text`, `ocr_used` |
| `tracking_extractions` | Every candidate an extraction pass found | Kept even when discarded, for audit + tuning. `confidence`, `signals`, `needs_review`, `chosen` |

### Shipments, packages, scans (FR-3, FR-4)
| Table | Purpose | Notes |
|---|---|---|
| `shipments` | The tracked unit (a carton group) | Canonical status + overlay, origin/destination/current position (all geocoded), ETA fields, `po_id` (nullable = Unmatched), `source_message_id`, `group_key` (global dedupe for forwarded emails), and the poll scheduler (`poll_state`, `next_poll_at`) |
| `packages` | Individual cartons | **Unique `(carrier, tracking_number)`** globally. Group status = least-advanced package (§12) |
| `scan_events` | Every carrier scan | **Unique `(package_id, event_at, raw_description)`** = idempotent ingest. Geocoded `lat/lon`; `canonical_type` from the status mapper |
| `carrier_poll_log` | One row per carrier API call | Quota accounting, latency, `used_fallback` (scrape bridge), errors |

### Matching & learning (FR-5)
| Table | Purpose |
|---|---|
| `po_matches` | Result + method + confidence + signals for each match attempt |
| `match_feedback` | A user re-linking a shipment to the right PO — the training signal |
| `review_queue` | Low-confidence extractions & unmatched shipments awaiting a human |

### Supporting
| Table | Purpose |
|---|---|
| `geocode_cache` | `city|state → lat/lon`; the hub table covering ~95% of scans (FR-3). **Global, not tenant-scoped** — it holds no tenant data |
| `watch_list` | Per-user PO/shipment watches (FR-10) |
| `notifications` | Digest & alert delivery log (FR-10) |
| `audit_log` | Generic actor/action/entity trail |

---

## 3. Data flow, mapped to tables

```
Gmail/Graph push ─▶ email_messages (idempotent on provider_message_id)
                     │  + email_attachments (OCR fallback)
                     ▼
   extract tracking ─▶ tracking_extractions (candidates + confidence + signals)
                     │    low confidence ─▶ review_queue
                     ▼
        create/find ─▶ shipments  ◀── packages (unique carrier+tracking)
                     │
      match to PO ───▶ po_matches ─▶ shipments.po_id
                     │    no match ─▶ review_queue (still visible as "Unmatched")
                     ▼
   poll scheduler ──▶ carrier_poll_log ─▶ scan_events (idempotent)
                     │                        │
                     │        normalize ──────┘─▶ shipments.canonical_status + overlay
                     ▼
             UI reads shipments + packages + scan_events + po + email
```

`shipments.next_poll_at` drives the refresh worker. A **partial index**
(`shipments_poll_due_idx ... WHERE poll_state <> 'STOPPED'`) keeps that hot query
cheap: delivered/closed shipments leave the index entirely. Refresh cadence
(FR-3): in-transit every 30–60 min, out-for-delivery every 15 min, delivered stops.

---

## 4. Row-level security (tenant isolation)

Enable + **force** RLS on every tenant table and attach one policy:

```sql
CREATE POLICY tenant_isolation ON <table>
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());
```

`app_current_tenant()` reads a per-transaction GUC. Each request runs:

```sql
BEGIN;
SET LOCAL app.tenant_id = '<uuid>';   -- from the portal session token
-- ... queries automatically scoped ...
COMMIT;
```

The application connects as a **non-superuser** role (RLS not bypassed). Child
tables without their own `tenant_id` (`po_lines`, `email_attachments`,
`user_branches`, `vendor_domains`, `vendor_origins`) inherit isolation through an
`EXISTS` join to their parent. `geocode_cache` is intentionally global.

`npm run db:check` applies both migrations to real Postgres and asserts: tenant A
sees only A's rows, tenant B only B's, and **no tenant set sees nothing**.

---

## 5. Indexing summary

- Tenant-scoped hot paths: `shipments (tenant_id, canonical_status)`,
  `(tenant_id, overlay)`, `(tenant_id, destination_branch_id)`.
- Idempotency / dedupe: the three unique keys in §1.3.
- Scheduler: partial `shipments_poll_due_idx` on `next_poll_at`.
- Matching: `purchase_orders (tenant_id, erp_po_number)` and
  `(tenant_id, branch_id, status)`; `vendor_domains(domain)` unique.
- Timelines: `scan_events (package_id, event_at)`.
- Review/inbox: `review_queue (tenant_id, state)`, `notifications (user_id, read_at)`.

---

## 6. Retention & privacy (§8, §12)

- Email access is read-only and scoped to designated mailboxes.
- Store only shipment-relevant snippets in `email_messages.snippet`; full raw MIME
  is encrypted in object storage and referenced, with a shorter TTL than the
  shipment record.
- `carrier_poll_log` and `audit_log` are the compliance surfaces; partition by
  month and expire on the client's retention policy.
- Register the module and its data flows in Ignition per client AI-usage policy.

---

## 7. What's deliberately deferred

- **LTL/freight** (Phase 3): the `carrier` enum already includes `LTL`; PRO-number
  tracking needs its own package/scan variants.
- **EDI 856 ASN ingest** (Phase 2): lands beside email as another source feeding
  `shipments`; add an `ingest_source` discriminator when it arrives.
- **ERP write-back**: v1 is read-only against the PO file; no write path exists by
  design.
- **Customer-scoped visibility** (Phase 2): `users.role = CUSTOMER` scoped to
  linked sales orders via a `customer_orders` join table (not yet modeled).
