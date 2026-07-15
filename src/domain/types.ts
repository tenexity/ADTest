// Core data model (PRD §7), expressed as the read-side shapes the UI consumes.
// The database schema in db/schema.ts is the write-side source of truth; these
// are the denormalized views the tracker renders.

export type Carrier = "UPS" | "FEDEX" | "USPS";

export type CanonicalStatus =
  | "LABEL_CREATED"
  | "PICKED_UP"
  | "IN_TRANSIT"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED";

// Exception overlays sit on top of the linear status (PRD FR-4).
export type StatusOverlay = "DELAYED" | "EXCEPTION" | "STALLED" | null;

export interface GeoPoint {
  city: string;
  state: string;
  lat: number;
  lon: number;
}

export interface Branch extends GeoPoint {
  id: string;
  name: string;
  code: string; // e.g. "CHA" Chattanooga
}

export interface Vendor {
  id: string;
  name: string;
  domain: string; // sender domain used as a matching signal
  origin: GeoPoint; // typical ship-from DC
}

export interface PoLine {
  item: string;
  description: string;
  qty: number;
  unit: string;
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  vendorId: string;
  vendorName: string;
  branchId: string;
  promiseDate: string; // ISO date
  value: number;
  lines: PoLine[];
}

export interface ScanEvent {
  timestamp: string; // ISO
  rawDescription: string;
  canonicalType: CanonicalStatus | "SCAN";
  location: GeoPoint | null;
}

export interface EmailSource {
  messageId: string;
  mailbox: string;
  sender: string;
  senderDomain: string;
  subject: string;
  receivedAt: string; // ISO
  snippet: string; // shipment-relevant excerpt only (privacy, PRD §12)
  confidence: number; // 0..1 extraction confidence
}

export interface Package {
  trackingNumber: string;
  status: CanonicalStatus;
  overlay: StatusOverlay;
  currentPosition: GeoPoint | null;
  lastScanAt: string | null;
  scanEvents: ScanEvent[];
}

export interface Shipment {
  id: string;
  carrier: Carrier;
  serviceLevel: string;
  // Group-level rollup across packages (least-advanced package wins, PRD §12).
  status: CanonicalStatus;
  overlay: StatusOverlay;
  rawStatus: string;
  shipDate: string; // ISO
  originalEta: string; // ISO
  currentEta: string; // ISO
  deliveredAt: string | null;
  pieces: number;
  weightLbs: number;
  origin: GeoPoint;
  destination: GeoPoint & { branchId: string | null; type: "BRANCH" | "JOBSITE" };
  currentPosition: GeoPoint | null;
  lastScanAt: string | null;
  packages: Package[];
  po: PurchaseOrder | null; // null => Unmatched (still shown, PRD FR-5)
  matchConfidence: number; // 0..1
  matchSignals: string[]; // why it matched, for the trust/debug card
  email: EmailSource;
}

export interface Tenant {
  id: string;
  name: string;
  erp: "Eclipse" | "Prophet 21" | "SX.e";
  hqCity: string;
  branches: Branch[];
}
