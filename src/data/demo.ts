import type {
  Branch,
  CanonicalStatus,
  Carrier,
  EmailSource,
  PurchaseOrder,
  ScanEvent,
  Shipment,
  StatusOverlay,
  Tenant,
  Vendor,
} from "../domain/types";
import { canonicalizeEvent, deriveOverlay } from "../domain/status";
import { CITIES, toGeo } from "../geo/cities";

// Deterministic "now" so the demo (ETAs, current positions, delay flags) is
// stable across reloads and screenshots. 2026-07-15, mid-afternoon ET.
export const NOW = new Date("2026-07-15T18:00:00.000Z");

const HOUR = 3600_000;
function iso(hoursFromNow: number): string {
  return new Date(NOW.getTime() + hoursFromNow * HOUR).toISOString();
}
function isoDate(daysFromNow: number): string {
  return new Date(NOW.getTime() + daysFromNow * 24 * HOUR).toISOString().slice(0, 10);
}

// --- Tenant & branches -----------------------------------------------------

const BRANCH_DEFS: Array<[key: keyof typeof CITIES, code: string, name: string]> = [
  ["chattanooga", "CHA", "Chattanooga (HQ)"],
  ["knoxville", "KNX", "Knoxville"],
  ["nashville", "NAS", "Nashville"],
  ["memphis", "MEM", "Memphis"],
  ["atlanta", "ATL", "Atlanta"],
  ["augusta", "AUG", "Augusta"],
  ["birmingham", "BHM", "Birmingham"],
  ["huntsville", "HSV", "Huntsville"],
  ["greenville", "GVL", "Greenville"],
  ["columbia", "CLA", "Columbia"],
  ["asheville", "AVL", "Asheville"],
  ["charlotte_br", "CLT", "Charlotte"],
];

export const BRANCHES: Branch[] = BRANCH_DEFS.map(([key, code, name]) => {
  const c = CITIES[key];
  return { id: `br_${code.toLowerCase()}`, code, name, city: c.city, state: c.state, lat: c.lat, lon: c.lon };
});

const branchByKey = (key: keyof typeof CITIES) =>
  BRANCHES.find((b) => b.city === CITIES[key].city && b.state === CITIES[key].state)!;

export const TENANT: Tenant = {
  id: "tnt_crestline",
  name: "Crestline Supply Co.",
  erp: "Eclipse",
  hqCity: "Chattanooga, TN",
  branches: BRANCHES,
};

// --- Vendors ---------------------------------------------------------------

const VENDOR_DEFS: Array<[id: string, name: string, domain: string, originKey: keyof typeof CITIES]> = [
  ["ven_victaulic", "Victaulic", "victaulic.com", "easton_pa"],
  ["ven_nibco", "NIBCO", "nibco.com", "elkhart_in"],
  ["ven_rheem", "Rheem", "rheem.com", "montgomery_al"],
  ["ven_bradford", "Bradford White", "bradfordwhite.com", "middleville_mi"],
  ["ven_uponor", "Uponor", "uponor.com", "apple_valley_mn"],
  ["ven_charlotte", "Charlotte Pipe", "charlottepipe.com", "charlotte_nc"],
  ["ven_watts", "Watts Water", "watts.com", "north_andover_ma"],
  ["ven_zurn", "Zurn", "zurn.com", "milwaukee_wi"],
  ["ven_siouxchief", "Sioux Chief", "siouxchief.com", "peculiar_mo"],
  ["ven_rectorseal", "RectorSeal", "rectorseal.com", "houston_tx"],
  ["ven_taco", "Taco Comfort", "tacocomfort.com", "cranston_ri"],
  ["ven_weilmclain", "Weil-McLain", "weil-mclain.com", "michigan_city_in"],
];

export const VENDORS: Vendor[] = VENDOR_DEFS.map(([id, name, domain, originKey]) => ({
  id,
  name,
  domain,
  origin: toGeo(originKey),
}));

const vendorById = (id: string) => VENDORS.find((v) => v.id === id)!;

// --- Purchase orders (read model from ERP) ---------------------------------

interface PoSpec {
  poNumber: string;
  vendorId: string;
  branchKey: keyof typeof CITIES;
  promiseDays: number; // relative to NOW
  value: number;
  lines: Array<[item: string, description: string, qty: number, unit: string]>;
}

const PO_SPECS: PoSpec[] = [
  { poNumber: "CRE-4408817", vendorId: "ven_victaulic", branchKey: "chattanooga", promiseDays: 1, value: 12840.5, lines: [["V077-QC", 'Style 77 Rigid Coupling 4"', 48, "EA"], ["V009N-6", 'No.9 Reducing Coupling 6x4"', 24, "EA"]] },
  { poNumber: "CRE-4408902", vendorId: "ven_nibco", branchKey: "knoxville", promiseDays: -1, value: 6120.0, lines: [["NL2 Series", '2" Bronze Ball Valve', 60, "EA"], ["NL1 Series", '1" Bronze Ball Valve', 120, "EA"]] },
  { poNumber: "CRE-4409033", vendorId: "ven_rheem", branchKey: "atlanta", promiseDays: 2, value: 21455.0, lines: [["XE50T10H45U0", "ProTerra 50gal Heat Pump WH", 12, "EA"]] },
  { poNumber: "CRE-4409120", vendorId: "ven_bradford", branchKey: "nashville", promiseDays: 0, value: 9880.0, lines: [["RG240T6N", "40gal Atmospheric Gas WH", 20, "EA"]] },
  { poNumber: "CRE-4409188", vendorId: "ven_uponor", branchKey: "birmingham", promiseDays: 3, value: 4310.75, lines: [['F1040750', '3/4" AquaPEX Coil 300ft', 30, "COIL"]] },
  { poNumber: "CRE-4409245", vendorId: "ven_charlotte", branchKey: "memphis", promiseDays: 1, value: 3760.25, lines: [["PVC 4x10 SCH40", '4" PVC DWV Pipe 10ft', 200, "EA"]] },
  { poNumber: "CRE-4409301", vendorId: "ven_watts", branchKey: "greenville", promiseDays: 2, value: 8290.0, lines: [["LFN36-M1", '3/4" Pressure Reducing Valve', 45, "EA"]] },
  { poNumber: "CRE-4409355", vendorId: "ven_zurn", branchKey: "huntsville", promiseDays: 4, value: 15600.0, lines: [["Z1200-KC", "Floor Drain w/ Trap Primer", 36, "EA"]] },
  { poNumber: "CRE-4409390", vendorId: "ven_siouxchief", branchKey: "columbia", promiseDays: 1, value: 2140.0, lines: [["696-2PK", "PowerVent Air Admittance Valve", 80, "EA"]] },
  { poNumber: "CRE-4409412", vendorId: "ven_rectorseal", branchKey: "augusta", promiseDays: 0, value: 1985.5, lines: [["23631", "Nokorode Regular Paste Flux", 144, "EA"]] },
  { poNumber: "CRE-4409466", vendorId: "ven_taco", branchKey: "asheville", promiseDays: 2, value: 7420.0, lines: [["007-F5", "Cast Iron Circulator Pump", 24, "EA"]] },
  { poNumber: "CRE-4409501", vendorId: "ven_weilmclain", branchKey: "charlotte_br", promiseDays: 5, value: 28900.0, lines: [["CGA-4-PIDN", "Gold CGa Gas Boiler", 6, "EA"]] },
  { poNumber: "CRE-4409540", vendorId: "ven_victaulic", branchKey: "chattanooga", promiseDays: 3, value: 5610.0, lines: [["V741", '4" Butterfly Valve', 30, "EA"]] },
  { poNumber: "CRE-4409588", vendorId: "ven_nibco", branchKey: "nashville", promiseDays: 1, value: 4025.0, lines: [["S-113", '2" Copper 90 Elbow', 200, "EA"]] },
  { poNumber: "CRE-4409640", vendorId: "ven_rheem", branchKey: "memphis", promiseDays: 6, value: 33200.0, lines: [["RA1448AJ1NA", "3.5-Ton 14 SEER Condenser", 14, "EA"]] },
  { poNumber: "CRE-4409702", vendorId: "ven_charlotte", branchKey: "knoxville", promiseDays: 2, value: 2890.0, lines: [["CI 3x5 NH", '3" Cast Iron No-Hub Pipe 5ft', 150, "EA"]] },
];

export const PURCHASE_ORDERS: PurchaseOrder[] = PO_SPECS.map((s, i) => {
  const v = vendorById(s.vendorId);
  const br = branchByKey(s.branchKey);
  return {
    id: `po_${i + 1}`,
    poNumber: s.poNumber,
    vendorId: v.id,
    vendorName: v.name,
    branchId: br.id,
    promiseDate: isoDate(s.promiseDays),
    value: s.value,
    lines: s.lines.map(([item, description, qty, unit]) => ({ item, description, qty, unit })),
  };
});

const poByNumber = (n: string) => PURCHASE_ORDERS.find((p) => p.poNumber === n) ?? null;

// --- Shipment factory ------------------------------------------------------

const SERVICE: Record<Carrier, string[]> = {
  UPS: ["UPS Ground", "UPS 2nd Day Air", "UPS Next Day Air Saver"],
  FEDEX: ["FedEx Ground", "FedEx Express Saver", "FedEx 2Day"],
  USPS: ["USPS Priority Mail", "USPS Ground Advantage"],
};

interface ScanSpec {
  key: keyof typeof CITIES;
  hoursAgo: number;
  desc: string;
}

interface ShipSpec {
  id: string;
  carrier: Carrier;
  serviceIdx: number;
  tracking: string;
  poNumber: string | null;
  vendorId: string;
  originKey: keyof typeof CITIES;
  destBranchKey?: keyof typeof CITIES;
  jobsiteKey?: keyof typeof CITIES;
  pieces: number;
  weightLbs: number;
  shipHoursAgo: number;
  originalEtaDays: number;
  currentEtaDays: number;
  status: CanonicalStatus;
  explicitException?: boolean;
  scans: ScanSpec[];
  email: { subject: string; snippet: string; confidence: number; mailbox?: string };
  extraPackages?: Array<{ tracking: string; status: CanonicalStatus; scans: ScanSpec[] }>;
}

function buildScans(specs: ScanSpec[]): ScanEvent[] {
  return specs
    .map((s) => {
      const c = CITIES[s.key];
      return {
        timestamp: iso(-s.hoursAgo),
        rawDescription: s.desc,
        canonicalType: canonicalizeEvent(s.desc),
        location: { city: c.city, state: c.state, lat: c.lat, lon: c.lon },
      } as ScanEvent;
    })
    .sort((a, b) => +new Date(b.timestamp) - +new Date(a.timestamp)); // newest first
}

function buildShipment(spec: ShipSpec): Shipment {
  const vendor = vendorById(spec.vendorId);
  const po = spec.poNumber ? poByNumber(spec.poNumber) : null;
  const scans = buildScans(spec.scans);
  const latest = scans[0] ?? null;
  const lastScanAt = latest?.timestamp ?? null;
  const currentEta = isoDate(spec.currentEtaDays);
  const originalEta = isoDate(spec.originalEtaDays);

  const overlay: StatusOverlay = deriveOverlay({
    status: spec.status,
    explicitException: !!spec.explicitException,
    currentEta,
    promiseDate: po?.promiseDate ?? null,
    originalEta,
    lastScanAt,
    now: NOW,
  });

  const dest = spec.jobsiteKey
    ? { ...toGeo(spec.jobsiteKey), branchId: null, type: "JOBSITE" as const }
    : { ...toGeo(spec.destBranchKey!), branchId: branchByKey(spec.destBranchKey!).id, type: "BRANCH" as const };

  const email: EmailSource = {
    messageId: `<${spec.id}@${vendor.domain}>`,
    mailbox: spec.email.mailbox ?? "purchasing@crestlinesupply.com",
    sender: `shipping@${vendor.domain}`,
    senderDomain: vendor.domain,
    subject: spec.email.subject,
    receivedAt: iso(-spec.shipHoursAgo + 2),
    snippet: spec.email.snippet,
    confidence: spec.email.confidence,
  };

  const packages = [
    {
      trackingNumber: spec.tracking,
      status: spec.status,
      overlay,
      currentPosition: latest?.location ?? null,
      lastScanAt,
      scanEvents: scans,
    },
    ...(spec.extraPackages ?? []).map((p) => {
      const ps = buildScans(p.scans);
      return {
        trackingNumber: p.tracking,
        status: p.status,
        overlay: null,
        currentPosition: ps[0]?.location ?? null,
        lastScanAt: ps[0]?.timestamp ?? null,
        scanEvents: ps,
      };
    }),
  ];

  return {
    id: spec.id,
    carrier: spec.carrier,
    serviceLevel: SERVICE[spec.carrier][spec.serviceIdx],
    status: spec.status,
    overlay,
    rawStatus: latest?.rawDescription ?? "Label created",
    shipDate: iso(-spec.shipHoursAgo),
    originalEta,
    currentEta,
    deliveredAt: spec.status === "DELIVERED" ? lastScanAt : null,
    pieces: spec.pieces,
    weightLbs: spec.weightLbs,
    origin: toGeo(spec.originKey),
    destination: dest,
    currentPosition: spec.status === "DELIVERED" ? dest : latest?.location ?? null,
    lastScanAt,
    packages,
    po,
    matchConfidence: po ? (spec.email.confidence > 0.9 ? 0.98 : 0.8) : 0,
    matchSignals: po ? [`PO# ${po.poNumber} echoed in email`, `vendor ${vendor.name} from sender domain`] : [],
    email,
  };
}

// --- The shipments ---------------------------------------------------------
// Origin → hub → hub → destination timelines. Statuses span the full taxonomy
// plus every exception overlay and edge case in the PRD.

const SHIP_SPECS: ShipSpec[] = [
  {
    id: "shp_1001", carrier: "UPS", serviceIdx: 0, tracking: "1Z999AA10123456784",
    poNumber: "CRE-4408817", vendorId: "ven_victaulic", originKey: "easton_pa", destBranchKey: "chattanooga",
    pieces: 6, weightLbs: 940, shipHoursAgo: 52, originalEtaDays: 1, currentEtaDays: 1, status: "IN_TRANSIT",
    scans: [
      { key: "easton_pa", hoursAgo: 52, desc: "Origin scan – picked up" },
      { key: "harrisburg_pa", hoursAgo: 44, desc: "Departed facility" },
      { key: "louisville_ky", hoursAgo: 20, desc: "Arrived at facility – Worldport" },
      { key: "nashville_hub", hoursAgo: 6, desc: "In transit – on the way" },
    ],
    email: { subject: "Your Victaulic order CRE-4408817 has shipped (UPS 1Z999AA10123456784)", snippet: "Order CRE-4408817 shipped via UPS. Tracking: 1Z999AA10123456784. 6 pkgs, 940 lb.", confidence: 0.98 },
  },
  {
    id: "shp_1002", carrier: "FEDEX", serviceIdx: 0, tracking: "961234510123456784000",
    poNumber: "CRE-4408902", vendorId: "ven_nibco", originKey: "elkhart_in", destBranchKey: "knoxville",
    pieces: 4, weightLbs: 610, shipHoursAgo: 70, originalEtaDays: -1, currentEtaDays: 0, status: "IN_TRANSIT",
    scans: [
      { key: "elkhart_in", hoursAgo: 70, desc: "Shipment information sent to FedEx" },
      { key: "indianapolis_in", hoursAgo: 60, desc: "Picked up" },
      { key: "memphis_hub", hoursAgo: 30, desc: "At FedEx destination facility" },
      { key: "nashville_hub", hoursAgo: 5, desc: "In transit" },
    ],
    email: { subject: "FedEx shipment notification – PO CRE-4408902", snippet: "PO CRE-4408902 from NIBCO. FedEx Ground 9612 3451 0123 4567 8400 0. Est. delivery slipped.", confidence: 0.94 },
  },
  {
    id: "shp_1003", carrier: "UPS", serviceIdx: 1, tracking: "1Z88E7R60298761234",
    poNumber: "CRE-4409033", vendorId: "ven_rheem", originKey: "montgomery_al", destBranchKey: "atlanta",
    pieces: 12, weightLbs: 2640, shipHoursAgo: 8, originalEtaDays: 2, currentEtaDays: 2, status: "PICKED_UP",
    scans: [
      { key: "montgomery_al", hoursAgo: 8, desc: "Origin scan – received by carrier" },
    ],
    email: { subject: "Rheem Ship Confirmation | CRE-4409033", snippet: "12 ProTerra heat pump water heaters. UPS 2nd Day Air 1Z88E7R60298761234.", confidence: 0.97 },
  },
  {
    id: "shp_1004", carrier: "FEDEX", serviceIdx: 1, tracking: "770123456782",
    poNumber: "CRE-4409120", vendorId: "ven_bradford", originKey: "middleville_mi", destBranchKey: "nashville",
    pieces: 20, weightLbs: 1980, shipHoursAgo: 40, originalEtaDays: 0, currentEtaDays: 0, status: "OUT_FOR_DELIVERY",
    scans: [
      { key: "middleville_mi", hoursAgo: 40, desc: "Picked up" },
      { key: "indianapolis_in", hoursAgo: 30, desc: "Departed FedEx hub" },
      { key: "nashville_hub", hoursAgo: 10, desc: "At local FedEx facility" },
      { key: "nashville", hoursAgo: 2, desc: "On FedEx vehicle for delivery" },
    ],
    email: { subject: "Bradford White order shipped – FedEx 7701 2345 6782", snippet: "PO CRE-4409120, FedEx Express Saver tracking 770123456782. Out for delivery today.", confidence: 0.9 },
  },
  {
    id: "shp_1005", carrier: "UPS", serviceIdx: 0, tracking: "1Z4WY8E30356129884",
    poNumber: "CRE-4409188", vendorId: "ven_uponor", originKey: "apple_valley_mn", destBranchKey: "birmingham",
    pieces: 30, weightLbs: 1200, shipHoursAgo: 26, originalEtaDays: 3, currentEtaDays: 3, status: "IN_TRANSIT",
    scans: [
      { key: "apple_valley_mn", hoursAgo: 26, desc: "Origin scan" },
      { key: "chicago_il", hoursAgo: 16, desc: "Departed facility" },
      { key: "louisville_ky", hoursAgo: 4, desc: "Arrived at facility" },
    ],
    email: { subject: "Uponor – Shipment for PO CRE-4409188", snippet: "30 coils 3/4in AquaPEX. UPS Ground 1Z4WY8E30356129884.", confidence: 0.96 },
  },
  {
    id: "shp_1006", carrier: "USPS", serviceIdx: 0, tracking: "9405511899223197428490",
    poNumber: "CRE-4409412", vendorId: "ven_rectorseal", originKey: "houston_tx", destBranchKey: "augusta",
    pieces: 2, weightLbs: 48, shipHoursAgo: 34, originalEtaDays: 0, currentEtaDays: 0, status: "OUT_FOR_DELIVERY",
    scans: [
      { key: "houston_tx", hoursAgo: 34, desc: "USPS in possession of item" },
      { key: "atlanta_hub", hoursAgo: 14, desc: "Arrived at USPS Regional Facility" },
      { key: "augusta", hoursAgo: 3, desc: "Out for delivery" },
    ],
    email: { subject: "RectorSeal shipment – USPS 9405 5118 9922 3197 4284 90", snippet: "PO CRE-4409412. USPS Priority tracking 9405511899223197428490.", confidence: 0.88 },
  },
  {
    id: "shp_1007", carrier: "FEDEX", serviceIdx: 0, tracking: "961105410123456789012",
    poNumber: "CRE-4409245", vendorId: "ven_charlotte", originKey: "charlotte_nc", destBranchKey: "memphis",
    pieces: 8, weightLbs: 1520, shipHoursAgo: 30, originalEtaDays: 1, currentEtaDays: 2, status: "IN_TRANSIT",
    scans: [
      { key: "charlotte_nc", hoursAgo: 30, desc: "Picked up" },
      { key: "greensboro_nc", hoursAgo: 22, desc: "Departed FedEx location" },
      { key: "atlanta_hub", hoursAgo: 10, desc: "In transit – delay, weather" },
    ],
    email: { subject: "Charlotte Pipe – FedEx Ground shipment CRE-4409245", snippet: "8 pkgs 4in PVC DWV. FedEx 9611 0541 0123 4567 8901 2. Weather delay in ATL.", confidence: 0.92 },
  },
  {
    id: "shp_1008", carrier: "UPS", serviceIdx: 0, tracking: "1Z7X119W0398452271",
    poNumber: "CRE-4409301", vendorId: "ven_watts", originKey: "north_andover_ma", destBranchKey: "greenville",
    pieces: 5, weightLbs: 340, shipHoursAgo: 58, originalEtaDays: 2, currentEtaDays: 2, status: "IN_TRANSIT",
    scans: [
      { key: "north_andover_ma", hoursAgo: 58, desc: "Origin scan" },
      { key: "harrisburg_pa", hoursAgo: 40, desc: "Departed facility" },
      { key: "greensboro_nc", hoursAgo: 12, desc: "Arrived at facility" },
    ],
    email: { subject: "Watts order CRE-4409301 shipped", snippet: "PRV shipment, UPS 1Z7X119W0398452271, PO CRE-4409301.", confidence: 0.95 },
  },
  {
    id: "shp_1009", carrier: "FEDEX", serviceIdx: 2, tracking: "884455667722",
    poNumber: "CRE-4409355", vendorId: "ven_zurn", originKey: "milwaukee_wi", destBranchKey: "huntsville",
    pieces: 9, weightLbs: 1240, shipHoursAgo: 14, originalEtaDays: 4, currentEtaDays: 4, status: "IN_TRANSIT",
    scans: [
      { key: "milwaukee_wi", hoursAgo: 14, desc: "Shipment information sent to FedEx" },
      { key: "chicago_il", hoursAgo: 6, desc: "Picked up" },
    ],
    email: { subject: "Zurn Industries – FedEx 2Day 8844 5566 7722", snippet: "PO CRE-4409355, 36 floor drains. FedEx 884455667722.", confidence: 0.86 },
  },
  {
    id: "shp_1010", carrier: "USPS", serviceIdx: 1, tracking: "9205590199223197428491",
    poNumber: "CRE-4409390", vendorId: "ven_siouxchief", originKey: "peculiar_mo", destBranchKey: "columbia",
    pieces: 2, weightLbs: 62, shipHoursAgo: 44, originalEtaDays: 1, currentEtaDays: 1, status: "IN_TRANSIT",
    scans: [
      { key: "peculiar_mo", hoursAgo: 44, desc: "Accepted at USPS origin facility" },
      { key: "atlanta_hub", hoursAgo: 8, desc: "In transit to next facility" },
    ],
    email: { subject: "Sioux Chief shipment – PO CRE-4409390", snippet: "USPS Ground Advantage 9205 5901 9922 3197 4284 91.", confidence: 0.84 },
  },
  {
    id: "shp_1011", carrier: "UPS", serviceIdx: 2, tracking: "1Z00X6640312889907",
    poNumber: "CRE-4409466", vendorId: "ven_taco", originKey: "cranston_ri", destBranchKey: "asheville",
    pieces: 3, weightLbs: 210, shipHoursAgo: 46, originalEtaDays: 2, currentEtaDays: 2, status: "IN_TRANSIT",
    scans: [
      { key: "cranston_ri", hoursAgo: 46, desc: "Origin scan" },
      { key: "harrisburg_pa", hoursAgo: 30, desc: "Departed facility" },
      { key: "louisville_ky", hoursAgo: 8, desc: "Arrived at facility" },
    ],
    email: { subject: "Taco Comfort Solutions – UPS Next Day Air Saver", snippet: "24 circulator pumps, PO CRE-4409466. UPS 1Z00X6640312889907.", confidence: 0.93 },
  },
  {
    id: "shp_1012", carrier: "FEDEX", serviceIdx: 0, tracking: "962880210123456780055",
    poNumber: "CRE-4409501", vendorId: "ven_weilmclain", originKey: "michigan_city_in", destBranchKey: "charlotte_br",
    pieces: 6, weightLbs: 3120, shipHoursAgo: 18, originalEtaDays: 5, currentEtaDays: 5, status: "IN_TRANSIT",
    scans: [
      { key: "michigan_city_in", hoursAgo: 18, desc: "Picked up" },
      { key: "indianapolis_in", hoursAgo: 8, desc: "Departed FedEx hub" },
    ],
    email: { subject: "Weil-McLain boilers shipped – CRE-4409501", snippet: "6 CGa gas boilers. FedEx Ground 9628 8021 0123 4567 8005 5.", confidence: 0.91 },
  },
  // Delivered (trailing 7 days)
  {
    id: "shp_1013", carrier: "UPS", serviceIdx: 0, tracking: "1Z62F8A70345512299",
    poNumber: "CRE-4409540", vendorId: "ven_victaulic", originKey: "easton_pa", destBranchKey: "chattanooga",
    pieces: 4, weightLbs: 520, shipHoursAgo: 96, originalEtaDays: -1, currentEtaDays: -1, status: "DELIVERED",
    scans: [
      { key: "easton_pa", hoursAgo: 96, desc: "Origin scan" },
      { key: "louisville_ky", hoursAgo: 60, desc: "Departed facility" },
      { key: "chattanooga", hoursAgo: 20, desc: "Delivered – received by dock" },
    ],
    email: { subject: "Victaulic CRE-4409540 shipped", snippet: "4in butterfly valves. UPS 1Z62F8A70345512299.", confidence: 0.97 },
  },
  {
    id: "shp_1014", carrier: "FEDEX", serviceIdx: 0, tracking: "963001710123456781234",
    poNumber: "CRE-4409588", vendorId: "ven_nibco", originKey: "elkhart_in", destBranchKey: "nashville",
    pieces: 5, weightLbs: 430, shipHoursAgo: 80, originalEtaDays: -1, currentEtaDays: -1, status: "DELIVERED",
    scans: [
      { key: "elkhart_in", hoursAgo: 80, desc: "Picked up" },
      { key: "indianapolis_in", hoursAgo: 64, desc: "Departed FedEx hub" },
      { key: "nashville", hoursAgo: 30, desc: "Delivered – left at dock" },
    ],
    email: { subject: "NIBCO shipment delivered – CRE-4409588", snippet: "200 copper elbows. FedEx 9630 0171 0123 4567 8123 4.", confidence: 0.95 },
  },
  {
    id: "shp_1015", carrier: "USPS", serviceIdx: 0, tracking: "9405511899220000112233",
    poNumber: null, vendorId: "ven_rectorseal", originKey: "houston_tx", destBranchKey: "birmingham",
    pieces: 1, weightLbs: 14, shipHoursAgo: 100, originalEtaDays: -2, currentEtaDays: -2, status: "DELIVERED",
    scans: [
      { key: "houston_tx", hoursAgo: 100, desc: "USPS in possession of item" },
      { key: "jackson_ms", hoursAgo: 70, desc: "In transit to next facility" },
      { key: "birmingham", hoursAgo: 40, desc: "Delivered" },
    ],
    email: { subject: "Your package was delivered", snippet: "USPS 9405 5118 9922 0000 1122 33. No PO referenced in email.", confidence: 0.7 },
  },
  // Exception – address issue
  {
    id: "shp_1016", carrier: "FEDEX", serviceIdx: 0, tracking: "964550110123456782345",
    poNumber: "CRE-4409702", vendorId: "ven_charlotte", originKey: "charlotte_nc", destBranchKey: "knoxville",
    pieces: 7, weightLbs: 890, shipHoursAgo: 50, originalEtaDays: -1, currentEtaDays: 1, status: "IN_TRANSIT",
    explicitException: true,
    scans: [
      { key: "charlotte_nc", hoursAgo: 50, desc: "Picked up" },
      { key: "greensboro_nc", hoursAgo: 40, desc: "Departed FedEx location" },
      { key: "knoxville", hoursAgo: 12, desc: "Delivery exception – business closed, will reattempt" },
    ],
    email: { subject: "Charlotte Pipe CRE-4409702 – FedEx exception", snippet: "Delivery exception, business closed. FedEx 9645 5011 0123 4567 8234 5.", confidence: 0.9 },
  },
  // Stalled – no scan in >36h
  {
    id: "shp_1017", carrier: "UPS", serviceIdx: 0, tracking: "1Z9911X40367700181",
    poNumber: "CRE-4409640", vendorId: "ven_rheem", originKey: "montgomery_al", destBranchKey: "memphis",
    pieces: 14, weightLbs: 4200, shipHoursAgo: 92, originalEtaDays: 6, currentEtaDays: 6, status: "IN_TRANSIT",
    scans: [
      { key: "montgomery_al", hoursAgo: 92, desc: "Origin scan" },
      { key: "atlanta_hub", hoursAgo: 44, desc: "Arrived at facility" },
    ],
    email: { subject: "Rheem condensers shipped – CRE-4409640", snippet: "14 condensers. UPS 1Z9911X40367700181. Large freight-parcel move.", confidence: 0.94 },
  },
  // Multi-carton group (one PO, three packages) – rollup = least-advanced
  {
    id: "shp_1018", carrier: "FEDEX", serviceIdx: 0, tracking: "965120010123456783456",
    poNumber: "CRE-4409702", vendorId: "ven_charlotte", originKey: "charlotte_nc", destBranchKey: "knoxville",
    pieces: 3, weightLbs: 1100, shipHoursAgo: 28, originalEtaDays: 2, currentEtaDays: 2, status: "IN_TRANSIT",
    scans: [
      { key: "charlotte_nc", hoursAgo: 28, desc: "Picked up (carton 1 of 3)" },
      { key: "greensboro_nc", hoursAgo: 18, desc: "Departed FedEx location" },
    ],
    email: { subject: "Charlotte Pipe – 3 cartons FedEx Ground", snippet: "3 cartons. FedEx 9651 2000..., 9651 2001..., 9651 2002...", confidence: 0.89 },
    extraPackages: [
      { tracking: "965120010123456783457", status: "IN_TRANSIT", scans: [
        { key: "charlotte_nc", hoursAgo: 28, desc: "Picked up (carton 2 of 3)" },
        { key: "greensboro_nc", hoursAgo: 18, desc: "Departed FedEx location" },
      ] },
      { tracking: "965120010123456783458", status: "PICKED_UP", scans: [
        { key: "charlotte_nc", hoursAgo: 28, desc: "Picked up (carton 3 of 3)" },
      ] },
    ],
  },
  // Drop-ship to a job site (destination isn't a branch)
  {
    id: "shp_1019", carrier: "UPS", serviceIdx: 0, tracking: "1Z55A0V80323419779",
    poNumber: "CRE-4409540", vendorId: "ven_victaulic", originKey: "easton_pa", jobsiteKey: "jobsite_ooltewah",
    pieces: 2, weightLbs: 260, shipHoursAgo: 36, originalEtaDays: 1, currentEtaDays: 1, status: "IN_TRANSIT",
    scans: [
      { key: "easton_pa", hoursAgo: 36, desc: "Origin scan" },
      { key: "louisville_ky", hoursAgo: 10, desc: "Arrived at facility" },
    ],
    email: { subject: "Victaulic drop-ship to job site – Ooltewah TN", snippet: "Ship-to: Ooltewah job site, not branch. UPS 1Z55A0V80323419779.", confidence: 0.88 },
  },
  // Unmatched – no PO reference, ambiguous vendor
  {
    id: "shp_1020", carrier: "FEDEX", serviceIdx: 1, tracking: "551239908877",
    poNumber: null, vendorId: "ven_taco", originKey: "cranston_ri", destBranchKey: "atlanta",
    pieces: 1, weightLbs: 44, shipHoursAgo: 20, originalEtaDays: 2, currentEtaDays: 2, status: "IN_TRANSIT",
    scans: [
      { key: "cranston_ri", hoursAgo: 20, desc: "Picked up" },
      { key: "harrisburg_pa", hoursAgo: 8, desc: "Departed FedEx location" },
    ],
    email: { subject: "Shipment notification", snippet: "FedEx 5512 3990 8877. No PO or order number in message body.", confidence: 0.58, mailbox: "ap@crestlinesupply.com" },
  },
];

export const SHIPMENTS: Shipment[] = SHIP_SPECS.map(buildShipment);

// Convenience selectors used by the UI.
export function shipmentById(id: string): Shipment | undefined {
  return SHIPMENTS.find((s) => s.id === id);
}
