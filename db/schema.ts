// Meridian Inbound PO Tracker — database schema (Drizzle ORM / PostgreSQL).
//
// Design goals, mapped to the PRD:
//  - Multi-tenant with hard per-tenant isolation (§8). Every business row carries
//    tenant_id and is guarded by row-level security (see migrations/0001_init.sql).
//  - Full audit trail: every shipment traces to a source email, every status to a
//    carrier scan, every match to the signals that produced it (§8, FR-7).
//  - Idempotent ingestion: unique keys on provider message id and (carrier,
//    tracking_number) so re-delivered / forwarded emails never duplicate (FR-1, §12).
//  - A learning loop: manual match corrections are stored and feed the matcher (FR-5).
//
// Read this alongside docs/DATA-MODEL.md for the narrative and data-flow.

import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// ---------------------------------------------------------------------------
// Enums — canonical vocabularies shared with the domain layer (src/domain).
// ---------------------------------------------------------------------------

export const carrier = pgEnum("carrier", ["UPS", "FEDEX", "USPS", "LTL"]);
export const erpSystem = pgEnum("erp_system", ["ECLIPSE", "PROPHET_21", "SXE"]);
export const canonicalStatus = pgEnum("canonical_status", [
  "LABEL_CREATED",
  "PICKED_UP",
  "IN_TRANSIT",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
]);
export const statusOverlay = pgEnum("status_overlay", ["DELAYED", "EXCEPTION", "STALLED"]);
export const scanType = pgEnum("scan_canonical_type", [
  "LABEL_CREATED",
  "PICKED_UP",
  "IN_TRANSIT",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "SCAN",
]);
export const destinationType = pgEnum("destination_type", ["BRANCH", "JOBSITE"]);
export const mailboxProvider = pgEnum("mailbox_provider", ["GMAIL", "M365", "IMAP"]);
export const parseStatus = pgEnum("parse_status", ["PENDING", "PARSED", "NO_TRACKING", "REVIEW", "ERROR"]);
export const matchMethod = pgEnum("match_method", [
  "PO_ECHO",
  "VENDOR_ZIP",
  "VENDOR_VALUE",
  "VENDOR_SOLE_PO",
  "MANUAL",
  "UNMATCHED",
]);
export const reviewState = pgEnum("review_state", ["OPEN", "RESOLVED", "DISMISSED"]);
export const userRole = pgEnum("user_role", ["PURCHASING", "BRANCH_MANAGER", "INSIDE_SALES", "CUSTOMER", "ADMIN"]);
export const credentialAuth = pgEnum("credential_auth", ["OAUTH2", "API_KEY", "SCRAPE_BRIDGE"]);
export const credentialStatus = pgEnum("credential_status", ["PENDING", "ACTIVE", "REVOKED", "ERROR"]);
export const pollState = pgEnum("poll_state", ["ACTIVE", "FAST", "STOPPED"]);
export const notificationKind = pgEnum("notification_kind", ["ARRIVING_TODAY", "DELAYED", "EXCEPTION", "DELIVERED"]);
export const notificationChannel = pgEnum("notification_channel", ["EMAIL", "SLACK", "TEAMS", "IN_APP"]);

// Reusable column groups.
const id = () => uuid("id").defaultRandom().primaryKey();
const createdAt = () => timestamp("created_at", { withTimezone: true }).defaultNow().notNull();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).defaultNow().notNull();

// ---------------------------------------------------------------------------
// Tenancy, org, and users
// ---------------------------------------------------------------------------

export const tenants = pgTable("tenants", {
  id: id(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  erp: erpSystem("erp").notNull(),
  hqCity: text("hq_city"),
  timezone: text("timezone").default("America/New_York").notNull(),
  theme: jsonb("theme"), // white-label CSS custom-property overrides (FR-9)
  createdAt: createdAt(),
}, (t) => ({
  slugUq: uniqueIndex("tenants_slug_uq").on(t.slug),
}));

export const branches = pgTable("branches", {
  id: id(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  code: text("code").notNull(), // "CHA"
  name: text("name").notNull(),
  city: text("city").notNull(),
  state: text("state").notNull(),
  zip: text("zip").notNull(),
  lat: doublePrecision("lat").notNull(),
  lon: doublePrecision("lon").notNull(),
  timezone: text("timezone").default("America/New_York").notNull(),
  createdAt: createdAt(),
}, (t) => ({
  tenantCodeUq: uniqueIndex("branches_tenant_code_uq").on(t.tenantId, t.code),
  tenantZip: index("branches_tenant_zip_idx").on(t.tenantId, t.zip),
}));

export const users = pgTable("users", {
  id: id(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  name: text("name"),
  role: userRole("role").notNull().default("PURCHASING"),
  createdAt: createdAt(),
}, (t) => ({
  emailUq: uniqueIndex("users_tenant_email_uq").on(t.tenantId, t.email),
}));

// Which branches a user can see. Customer-scoped users (Phase 2) are scoped to
// their own sales orders instead, via a separate linkage not modeled here.
export const userBranches = pgTable("user_branches", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  branchId: uuid("branch_id").notNull().references(() => branches.id, { onDelete: "cascade" }),
}, (t) => ({
  pk: uniqueIndex("user_branches_pk").on(t.userId, t.branchId),
}));

// ---------------------------------------------------------------------------
// Vendors (with many sender domains and many ship-from DCs)
// ---------------------------------------------------------------------------

export const vendors = pgTable("vendors", {
  id: id(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  erpVendorId: text("erp_vendor_id"), // vendor id in the client ERP
  createdAt: createdAt(),
}, (t) => ({
  tenantName: index("vendors_tenant_name_idx").on(t.tenantId, t.name),
}));

export const vendorDomains = pgTable("vendor_domains", {
  id: id(),
  vendorId: uuid("vendor_id").notNull().references(() => vendors.id, { onDelete: "cascade" }),
  domain: text("domain").notNull(),
}, (t) => ({
  domainUq: uniqueIndex("vendor_domains_domain_uq").on(t.domain),
}));

export const vendorOrigins = pgTable("vendor_origins", {
  id: id(),
  vendorId: uuid("vendor_id").notNull().references(() => vendors.id, { onDelete: "cascade" }),
  label: text("label"),
  city: text("city").notNull(),
  state: text("state").notNull(),
  zip: text("zip"),
  lat: doublePrecision("lat"),
  lon: doublePrecision("lon"),
});

// ---------------------------------------------------------------------------
// Purchase orders — read model synced from the ERP (FR-5). Read-only in v1.
// ---------------------------------------------------------------------------

export const purchaseOrders = pgTable("purchase_orders", {
  id: id(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  erpPoNumber: text("erp_po_number").notNull(),
  vendorId: uuid("vendor_id").references(() => vendors.id),
  branchId: uuid("branch_id").references(() => branches.id),
  promiseDate: timestamp("promise_date", { withTimezone: true }),
  status: text("status").default("OPEN").notNull(), // OPEN / RECEIVED / CLOSED
  value: numeric("value", { precision: 12, scale: 2 }),
  currency: text("currency").default("USD").notNull(),
  erp: erpSystem("erp").notNull(),
  syncedAt: timestamp("synced_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  poUq: uniqueIndex("po_tenant_number_vendor_uq").on(t.tenantId, t.erpPoNumber, t.vendorId),
  tenantNumber: index("po_tenant_number_idx").on(t.tenantId, t.erpPoNumber),
  openByBranch: index("po_open_branch_idx").on(t.tenantId, t.branchId, t.status),
}));

export const poLines = pgTable("po_lines", {
  id: id(),
  poId: uuid("po_id").notNull().references(() => purchaseOrders.id, { onDelete: "cascade" }),
  lineNo: integer("line_no").notNull(),
  item: text("item").notNull(),
  description: text("description"),
  qty: numeric("qty", { precision: 12, scale: 2 }).notNull(),
  unit: text("unit").default("EA").notNull(),
  unitPrice: numeric("unit_price", { precision: 12, scale: 2 }),
}, (t) => ({
  poLineUq: uniqueIndex("po_lines_po_line_uq").on(t.poId, t.lineNo),
}));

// ---------------------------------------------------------------------------
// Email ingestion (FR-1) — the source of truth for auditability
// ---------------------------------------------------------------------------

export const carrierAccounts = pgTable("carrier_accounts", {
  id: id(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  carrier: carrier("carrier").notNull(),
  authType: credentialAuth("auth_type").notNull(),
  // We store a reference into a secret manager, never the secret itself.
  credentialRef: text("credential_ref").notNull(),
  status: credentialStatus("status").default("PENDING").notNull(),
  dailyQuota: integer("daily_quota"),
  createdAt: createdAt(),
}, (t) => ({
  tenantCarrierUq: uniqueIndex("carrier_accounts_tenant_carrier_uq").on(t.tenantId, t.carrier),
}));

export const mailboxes = pgTable("mailboxes", {
  id: id(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  provider: mailboxProvider("provider").notNull(),
  address: text("address").notNull(), // purchasing@, ap@, branch inboxes
  credentialRef: text("credential_ref").notNull(),
  // Provider cursor for incremental sync: Gmail historyId / Graph deltaToken.
  syncCursor: text("sync_cursor"),
  lastPolledAt: timestamp("last_polled_at", { withTimezone: true }),
  active: boolean("active").default(true).notNull(),
  createdAt: createdAt(),
}, (t) => ({
  addrUq: uniqueIndex("mailboxes_tenant_address_uq").on(t.tenantId, t.address),
}));

export const emailMessages = pgTable("email_messages", {
  id: id(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  mailboxId: uuid("mailbox_id").notNull().references(() => mailboxes.id, { onDelete: "cascade" }),
  providerMessageId: text("provider_message_id").notNull(), // idempotency key (FR-1)
  threadId: text("thread_id"),
  sender: text("sender").notNull(),
  senderDomain: text("sender_domain").notNull(),
  subject: text("subject"),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull(),
  // Privacy (§12): store only the shipment-relevant snippet, not the full body.
  snippet: text("snippet"),
  rawObjectRef: text("raw_object_ref"), // pointer to encrypted raw MIME in object store
  hasAttachments: boolean("has_attachments").default(false).notNull(),
  parseStatus: parseStatus("parse_status").default("PENDING").notNull(),
  createdAt: createdAt(),
}, (t) => ({
  msgUq: uniqueIndex("email_messages_provider_msg_uq").on(t.tenantId, t.providerMessageId),
  parseQueue: index("email_messages_parse_idx").on(t.tenantId, t.parseStatus),
}));

export const emailAttachments = pgTable("email_attachments", {
  id: id(),
  messageId: uuid("message_id").notNull().references(() => emailMessages.id, { onDelete: "cascade" }),
  filename: text("filename"),
  mime: text("mime"),
  objectRef: text("object_ref"),
  extractedText: text("extracted_text"),
  ocrUsed: boolean("ocr_used").default(false).notNull(),
});

// Every tracking-number candidate an extraction pass found, kept for audit and
// tuning even when discarded (FR-2, "review queue instead of silently failing").
export const trackingExtractions = pgTable("tracking_extractions", {
  id: id(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  messageId: uuid("message_id").notNull().references(() => emailMessages.id, { onDelete: "cascade" }),
  candidateNumber: text("candidate_number").notNull(),
  carrier: carrier("carrier").notNull(),
  checkDigitValid: boolean("check_digit_valid"),
  confidence: doublePrecision("confidence").notNull(),
  signals: jsonb("signals").$type<string[]>().default([]).notNull(),
  needsReview: boolean("needs_review").default(false).notNull(),
  chosen: boolean("chosen").default(false).notNull(),
  createdAt: createdAt(),
}, (t) => ({
  byMessage: index("tracking_extractions_message_idx").on(t.messageId),
}));

// ---------------------------------------------------------------------------
// Shipments, packages, scans (FR-3, FR-4) — the tracked entities
// ---------------------------------------------------------------------------

export const shipments = pgTable("shipments", {
  id: id(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  carrier: carrier("carrier").notNull(),
  serviceLevel: text("service_level"),
  canonicalStatus: canonicalStatus("canonical_status").notNull().default("LABEL_CREATED"),
  overlay: statusOverlay("overlay"),
  rawStatus: text("raw_status"),
  shipDate: timestamp("ship_date", { withTimezone: true }),
  originalEta: timestamp("original_eta", { withTimezone: true }),
  currentEta: timestamp("current_eta", { withTimezone: true }),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  pieces: integer("pieces").default(1).notNull(),
  weightLbs: doublePrecision("weight_lbs"),
  // Origin (geocoded).
  originCity: text("origin_city"),
  originState: text("origin_state"),
  originLat: doublePrecision("origin_lat"),
  originLon: doublePrecision("origin_lon"),
  // Destination — a branch or an arbitrary job site (§12).
  destinationType: destinationType("destination_type").default("BRANCH").notNull(),
  destinationBranchId: uuid("destination_branch_id").references(() => branches.id),
  destCity: text("dest_city"),
  destState: text("dest_state"),
  destLat: doublePrecision("dest_lat"),
  destLon: doublePrecision("dest_lon"),
  destZip: text("dest_zip"),
  // Approximate current position = last geocoded scan (FR-8).
  currentCity: text("current_city"),
  currentState: text("current_state"),
  currentLat: doublePrecision("current_lat"),
  currentLon: doublePrecision("current_lon"),
  lastScanAt: timestamp("last_scan_at", { withTimezone: true }),
  // Provenance & matching.
  sourceMessageId: uuid("source_message_id").references(() => emailMessages.id),
  extractionConfidence: doublePrecision("extraction_confidence"),
  poId: uuid("po_id").references(() => purchaseOrders.id), // null => Unmatched
  // Global dedupe key for forwarded/quoted emails repeating numbers (§12).
  groupKey: text("group_key"),
  // Polling scheduler.
  pollState: pollState("poll_state").default("ACTIVE").notNull(),
  nextPollAt: timestamp("next_poll_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => ({
  statusIdx: index("shipments_tenant_status_idx").on(t.tenantId, t.canonicalStatus),
  overlayIdx: index("shipments_tenant_overlay_idx").on(t.tenantId, t.overlay),
  branchIdx: index("shipments_tenant_branch_idx").on(t.tenantId, t.destinationBranchId),
  poIdx: index("shipments_po_idx").on(t.poId),
  // Partial index driving the refresh worker: only rows still being polled.
  pollDue: index("shipments_poll_due_idx").on(t.nextPollAt).where(sqlActive()),
}));

export const packages = pgTable("packages", {
  id: id(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  shipmentId: uuid("shipment_id").notNull().references(() => shipments.id, { onDelete: "cascade" }),
  carrier: carrier("carrier").notNull(),
  trackingNumber: text("tracking_number").notNull(),
  sequence: integer("sequence").default(1).notNull(), // carton N of M
  canonicalStatus: canonicalStatus("canonical_status").notNull().default("LABEL_CREATED"),
  overlay: statusOverlay("overlay"),
  currentCity: text("current_city"),
  currentState: text("current_state"),
  currentLat: doublePrecision("current_lat"),
  currentLon: doublePrecision("current_lon"),
  lastScanAt: timestamp("last_scan_at", { withTimezone: true }),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  weightLbs: doublePrecision("weight_lbs"),
  createdAt: createdAt(),
}, (t) => ({
  // Global idempotency: one row per (carrier, tracking number) (FR-1, §12).
  trackUq: uniqueIndex("packages_carrier_tracking_uq").on(t.carrier, t.trackingNumber),
  byShipment: index("packages_shipment_idx").on(t.shipmentId),
}));

export const scanEvents = pgTable("scan_events", {
  id: id(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  packageId: uuid("package_id").notNull().references(() => packages.id, { onDelete: "cascade" }),
  shipmentId: uuid("shipment_id").notNull().references(() => shipments.id, { onDelete: "cascade" }),
  eventAt: timestamp("event_at", { withTimezone: true }).notNull(),
  rawDescription: text("raw_description").notNull(),
  carrierEventCode: text("carrier_event_code"),
  canonicalType: scanType("canonical_type").notNull().default("SCAN"),
  city: text("city"),
  state: text("state"),
  lat: doublePrecision("lat"),
  lon: doublePrecision("lon"),
  ingestedAt: createdAt(),
}, (t) => ({
  // Idempotent scan ingest: same event never inserted twice.
  eventUq: uniqueIndex("scan_events_uq").on(t.packageId, t.eventAt, t.rawDescription),
  timeline: index("scan_events_package_time_idx").on(t.packageId, t.eventAt),
}));

// One row per carrier API call — quota accounting, latency, and debugging (§8).
export const carrierPollLog = pgTable("carrier_poll_log", {
  id: id(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  shipmentId: uuid("shipment_id").references(() => shipments.id, { onDelete: "cascade" }),
  carrier: carrier("carrier").notNull(),
  requestedAt: createdAt(),
  httpStatus: integer("http_status"),
  eventsAdded: integer("events_added").default(0).notNull(),
  latencyMs: integer("latency_ms"),
  usedFallback: boolean("used_fallback").default(false).notNull(), // scrape bridge (FR-3)
  error: text("error"),
}, (t) => ({
  byShipment: index("carrier_poll_log_shipment_idx").on(t.shipmentId),
}));

// ---------------------------------------------------------------------------
// Matching + learning loop (FR-5)
// ---------------------------------------------------------------------------

export const poMatches = pgTable("po_matches", {
  id: id(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  shipmentId: uuid("shipment_id").notNull().references(() => shipments.id, { onDelete: "cascade" }),
  poId: uuid("po_id").references(() => purchaseOrders.id),
  method: matchMethod("method").notNull(),
  confidence: doublePrecision("confidence").notNull(),
  signals: jsonb("signals").$type<string[]>().default([]).notNull(),
  isManual: boolean("is_manual").default(false).notNull(),
  createdAt: createdAt(),
}, (t) => ({
  byShipment: index("po_matches_shipment_idx").on(t.shipmentId),
}));

// A user re-linking a shipment to the correct PO. This is the training signal
// that improves auto-matching over time (FR-5, success metric §9).
export const matchFeedback = pgTable("match_feedback", {
  id: id(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  shipmentId: uuid("shipment_id").notNull().references(() => shipments.id, { onDelete: "cascade" }),
  oldPoId: uuid("old_po_id").references(() => purchaseOrders.id),
  newPoId: uuid("new_po_id").references(() => purchaseOrders.id),
  userId: uuid("user_id").references(() => users.id),
  createdAt: createdAt(),
});

// Extractions/matches parked for a human to resolve (FR-2, FR-5).
export const reviewQueue = pgTable("review_queue", {
  id: id(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  shipmentId: uuid("shipment_id").references(() => shipments.id, { onDelete: "cascade" }),
  messageId: uuid("message_id").references(() => emailMessages.id, { onDelete: "cascade" }),
  reason: text("reason").notNull(), // LOW_CONFIDENCE_EXTRACTION | UNMATCHED_PO | AMBIGUOUS
  state: reviewState("state").default("OPEN").notNull(),
  resolvedBy: uuid("resolved_by").references(() => users.id),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => ({
  openIdx: index("review_queue_open_idx").on(t.tenantId, t.state),
}));

// ---------------------------------------------------------------------------
// Geocode cache (FR-3) — hub city → lat/lon, covers ~95% of scans
// ---------------------------------------------------------------------------

export const geocodeCache = pgTable("geocode_cache", {
  id: id(),
  key: text("key").notNull(), // normalized "city|state"
  city: text("city").notNull(),
  state: text("state").notNull(),
  lat: doublePrecision("lat").notNull(),
  lon: doublePrecision("lon").notNull(),
  source: text("source").default("HUB_TABLE").notNull(),
  hits: integer("hits").default(0).notNull(),
  createdAt: createdAt(),
}, (t) => ({
  keyUq: uniqueIndex("geocode_cache_key_uq").on(t.key),
}));

// ---------------------------------------------------------------------------
// Notifications & watch lists (FR-10, Phase 2)
// ---------------------------------------------------------------------------

export const watchList = pgTable("watch_list", {
  id: id(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  shipmentId: uuid("shipment_id").references(() => shipments.id, { onDelete: "cascade" }),
  poId: uuid("po_id").references(() => purchaseOrders.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
});

export const notifications = pgTable("notifications", {
  id: id(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
  kind: notificationKind("kind").notNull(),
  channel: notificationChannel("channel").notNull(),
  shipmentId: uuid("shipment_id").references(() => shipments.id, { onDelete: "cascade" }),
  payload: jsonb("payload"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => ({
  inbox: index("notifications_user_idx").on(t.userId, t.readAt),
}));

// ---------------------------------------------------------------------------
// ERP sync bookkeeping + audit
// ---------------------------------------------------------------------------

export const erpSyncRuns = pgTable("erp_sync_runs", {
  id: id(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  erp: erpSystem("erp").notNull(),
  startedAt: createdAt(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  posUpserted: integer("pos_upserted").default(0).notNull(),
  status: text("status").default("RUNNING").notNull(),
  error: text("error"),
});

export const auditLog = pgTable("audit_log", {
  id: id(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  actor: text("actor"), // user id or "system:<worker>"
  action: text("action").notNull(),
  entity: text("entity").notNull(),
  entityId: uuid("entity_id"),
  meta: jsonb("meta"),
  createdAt: createdAt(),
}, (t) => ({
  byEntity: index("audit_log_entity_idx").on(t.tenantId, t.entity, t.entityId),
}));

// Helper for the partial poll index. Kept at the bottom so the import surface
// stays small; see migrations/0001_init.sql for the exact predicate.
import { sql } from "drizzle-orm";
function sqlActive() {
  return sql`poll_state <> 'STOPPED'`;
}
