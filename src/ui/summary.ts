import type { Shipment } from "../domain/types";
import { NOW } from "../data/demo";
import { ICONS } from "./icons";
import { carrierBadge, kpi, progressBar, statusChip } from "./components";
import { renderNetworkMap } from "./map";
import { escapeHtml, etaLabel, place } from "./format";
import type { AppState } from "./state";

export interface Kpis {
  inTransit: number;
  outForDelivery: number;
  delayed: number;
  deliveredWeek: number;
  avgTransitDays: number;
  exceptions: number;
}

const DAY = 86400_000;

export function computeKpis(all: Shipment[]): Kpis {
  let inTransit = 0, outForDelivery = 0, delayed = 0, deliveredWeek = 0, exceptions = 0;
  let transitSum = 0, transitN = 0;
  for (const s of all) {
    if (s.overlay === "DELAYED" || s.overlay === "STALLED") delayed++;
    if (s.overlay === "EXCEPTION") exceptions++;
    if (s.status === "OUT_FOR_DELIVERY") outForDelivery++;
    else if (s.status === "IN_TRANSIT" || s.status === "PICKED_UP" || s.status === "LABEL_CREATED") inTransit++;
    if (s.status === "DELIVERED" && s.deliveredAt) {
      const age = (NOW.getTime() - new Date(s.deliveredAt).getTime()) / DAY;
      if (age <= 7) deliveredWeek++;
      transitSum += (new Date(s.deliveredAt).getTime() - new Date(s.shipDate).getTime()) / DAY;
      transitN++;
    }
  }
  return {
    inTransit, outForDelivery, delayed, deliveredWeek, exceptions,
    avgTransitDays: transitN ? transitSum / transitN : 0,
  };
}

export function filterShipments(all: Shipment[], state: AppState): Shipment[] {
  const q = state.search.trim().toLowerCase();
  return all.filter((s) => {
    if (state.statusFilter !== "ALL") {
      const f = state.statusFilter;
      if (f === "DELAYED" && !(s.overlay === "DELAYED" || s.overlay === "STALLED")) return false;
      if (f === "EXCEPTION" && s.overlay !== "EXCEPTION") return false;
      if (f === "OUT_FOR_DELIVERY" && s.status !== "OUT_FOR_DELIVERY") return false;
      if (f === "IN_TRANSIT" && !(s.status === "IN_TRANSIT" || s.status === "PICKED_UP" || s.status === "LABEL_CREATED")) return false;
      if (f === "DELIVERED" && s.status !== "DELIVERED") return false;
      if (f === "UNMATCHED" && s.po) return false;
    }
    if (!q) return true;
    const hay = [s.po?.poNumber, s.po?.vendorName, s.carrier, s.destination.city, ...s.packages.map((p) => p.trackingNumber)]
      .filter(Boolean).join(" ").toLowerCase();
    return hay.includes(q);
  });
}

/** Delayed/exception first, then by ETA. */
function sortForTable(list: Shipment[]): Shipment[] {
  const weight = (s: Shipment) =>
    s.overlay === "EXCEPTION" ? 0 : s.overlay === "DELAYED" || s.overlay === "STALLED" ? 1 : s.status === "OUT_FOR_DELIVERY" ? 2 : 3;
  return [...list].sort((a, b) => weight(a) - weight(b) || +new Date(a.currentEta) - +new Date(b.currentEta));
}

function row(s: Shipment): string {
  const rowCls = s.overlay === "EXCEPTION" ? " is-exception" : s.overlay === "DELAYED" || s.overlay === "STALLED" ? " is-delayed" : "";
  const pkgNote = s.packages.length > 1 ? ` <span class="mpt-faint">· ${s.packages.length} cartons</span>` : "";
  return `<tr class="mpt-row${rowCls}" data-ship="${s.id}">
    <td><div class="mpt-po">${s.po ? escapeHtml(s.po.poNumber) : '<span class="mpt-muted">Unmatched</span>'}</div>
        <div class="mpt-vendor">${escapeHtml(s.po?.vendorName ?? s.email.senderDomain)}</div></td>
    <td>${carrierBadge(s)}<div class="mpt-track">${escapeHtml(s.packages[0].trackingNumber)}${pkgNote}</div></td>
    <td class="mpt-route-cell">${escapeHtml(s.origin.city)} → <b>${escapeHtml(s.destination.city)}</b></td>
    <td>${statusChip(s.status, s.overlay)}</td>
    <td class="mpt-eta">${etaLabel(s.currentEta)}<small>${escapeHtml(place(s.currentPosition))}</small></td>
    <td>${progressBar(s)}</td>
  </tr>`;
}

const STATUS_TABS: Array<[AppState["statusFilter"], string]> = [
  ["ALL", "All"],
  ["IN_TRANSIT", "In Transit"],
  ["OUT_FOR_DELIVERY", "Out for Delivery"],
  ["DELAYED", "Delayed"],
  ["EXCEPTION", "Exception"],
  ["DELIVERED", "Delivered"],
  ["UNMATCHED", "Unmatched"],
];

function attentionReason(s: Shipment): string {
  if (s.overlay === "EXCEPTION") return s.rawStatus;
  if (s.overlay === "STALLED") return `No carrier scan in over 36h · last seen ${place(s.currentPosition)}`;
  if (s.overlay === "DELAYED") {
    return s.po && new Date(s.currentEta) > new Date(s.po.promiseDate)
      ? `ETA ${etaLabel(s.currentEta)} — past PO promise ${etaLabel(s.po.promiseDate)}`
      : `ETA slipped to ${etaLabel(s.currentEta)}`;
  }
  return "";
}

function renderAttention(all: Shipment[]): string {
  const flagged = all
    .filter((s) => s.overlay)
    .sort((a, b) => (a.overlay === "EXCEPTION" ? -1 : 1) - (b.overlay === "EXCEPTION" ? -1 : 1));
  if (!flagged.length) return "";
  const rows = flagged
    .map((s) => {
      const color = s.overlay === "EXCEPTION" ? "var(--mpt-exception)" : "var(--mpt-delayed)";
      return `<div class="mpt-row" data-ship="${s.id}" style="display:flex;align-items:center;gap:12px;padding:12px;border-bottom:1px solid var(--mpt-border-soft);box-shadow:inset 3px 0 0 ${color}">
        <span class="mpt-icon-circle" style="background:${color === "var(--mpt-exception)" ? "rgba(239,68,68,.14)" : "rgba(245,158,11,.14)"};color:${color}">${s.overlay === "EXCEPTION" ? ICONS.alert : ICONS.clock}</span>
        <div style="flex:1;min-width:0">
          <div style="font-weight:700">${escapeHtml(s.po?.poNumber ?? "Unmatched")} <span class="mpt-vendor" style="font-weight:400">· ${escapeHtml(s.po?.vendorName ?? s.email.senderDomain)}</span></div>
          <div class="mpt-kpi-sub" style="margin-top:2px">${escapeHtml(attentionReason(s))}</div>
        </div>
        <span class="mpt-overlay-flag" style="background:${color === "var(--mpt-exception)" ? "rgba(239,68,68,.16)" : "rgba(245,158,11,.16)"};color:${color}">${s.overlay}</span>
      </div>`;
    })
    .join("");
  return `<section class="mpt-card mpt-panel">
    <div class="mpt-panel-head"><div><div class="mpt-eyebrow">Exceptions &amp; delays</div><h2>Needs attention</h2></div><span class="mpt-overlay-flag" style="background:rgba(245,158,11,.16);color:var(--mpt-delayed)">${flagged.length}</span></div>
    ${rows}
  </section>`;
}

export function renderSummary(all: Shipment[], state: AppState): string {
  const k = computeKpis(all);
  const list = sortForTable(filterShipments(all, state));

  const kpis = [
    kpi({ key: "IN_TRANSIT", label: "In Transit", value: k.inTransit, sub: "across all vendors", icon: ICONS.truck, color: "#1a7bff", active: state.statusFilter === "IN_TRANSIT" }),
    kpi({ key: "OUT_FOR_DELIVERY", label: "Out for Delivery", value: k.outForDelivery, sub: "arriving today", icon: ICONS.boxOut, color: "#22c55e", active: state.statusFilter === "OUT_FOR_DELIVERY" }),
    kpi({ key: "DELAYED", label: "Delayed", value: k.delayed, sub: `${k.exceptions} exceptions`, icon: ICONS.alert, color: "#f59e0b", active: state.statusFilter === "DELAYED" }),
    kpi({ key: "DELIVERED", label: "Delivered · 7d", value: k.deliveredWeek, sub: "trailing week", icon: ICONS.checkCircle, color: "#64748b", active: state.statusFilter === "DELIVERED" }),
    kpi({ key: "ALL", label: "Avg Transit", value: k.avgTransitDays.toFixed(1), sub: "days, delivered POs", icon: ICONS.gauge, color: "#1a7bff", active: false }),
  ].join("");

  const tabs = STATUS_TABS.map(
    ([key, label]) => `<button class="mpt-chipfilter${state.statusFilter === key ? " is-on" : ""}" data-status="${key}" type="button">${label}</button>`,
  ).join("");

  const rows = list.length
    ? list.map(row).join("")
    : `<tr><td colspan="6" class="mpt-empty">No shipments match this filter.</td></tr>`;

  return `
  <div class="mpt-kpis">${kpis}</div>
  <div class="mpt-grid">
    <div class="mpt-detail-col">
      <section class="mpt-card mpt-panel">
        <div class="mpt-panel-head">
          <div><div class="mpt-eyebrow">Inbound network</div><h2>Live shipment map</h2></div>
          <div class="mpt-live">Auto-refresh</div>
        </div>
        ${renderNetworkMap(all, state.hoveredId)}
      </section>
      ${renderAttention(all)}
    </div>
    <section class="mpt-card mpt-panel">
      <div class="mpt-panel-head">
        <div><div class="mpt-eyebrow">${list.length} shipments</div><h2>Tracking queue</h2></div>
      </div>
      <div class="mpt-filters">
        <div class="mpt-search">${ICONS.search}<input type="text" placeholder="Search PO, vendor, tracking #…" value="${escapeHtml(state.search)}" data-role="search"/></div>
      </div>
      <div class="mpt-filters">${tabs}</div>
      <div class="mpt-table-wrap">
        <table class="mpt-table">
          <thead><tr><th>PO / Vendor</th><th>Carrier / Tracking</th><th>Lane</th><th>Status</th><th>ETA</th><th>Progress</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </section>
  </div>`;
}
