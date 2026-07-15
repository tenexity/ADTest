import type { Shipment } from "../domain/types";
import { NATION_PATH, STATE_PATHS, VIEWBOX } from "../geo/us-map.generated";
import { arcPath, projectPt } from "../geo/projection";
import { effectiveStyle } from "../domain/status";
import { CARRIERS } from "../domain/carriers";
import { escapeHtml, place, relTime } from "./format";

function baseLayers(): string {
  const states = STATE_PATHS.map((d) => `<path class="state" d="${d}"/>`).join("");
  return `<path class="land" d="${NATION_PATH}"/>${states}`;
}

function beacon(x: number, y: number, color: string, glow: string, ping: boolean): string {
  return `
    ${ping ? `<circle class="mpt-beacon-ping" cx="${x}" cy="${y}" r="3" style="stroke:${glow}"/>` : ""}
    <circle class="mpt-beacon-core" cx="${x}" cy="${y}" r="3.4" style="fill:${color}"/>`;
}

/**
 * Network map for the summary: every active shipment as an arc into its branch,
 * with a pulsing current-position beacon. Each route is a hoverable group so the
 * table and map cross-highlight (linked brushing).
 */
export function renderNetworkMap(shipments: Shipment[], activeId: string | null): string {
  const active = shipments.filter((s) => s.status !== "DELIVERED");

  // Unique branch + origin nodes.
  const branchNodes = new Map<string, { x: number; y: number; label: string }>();
  const originNodes = new Map<string, { x: number; y: number }>();
  for (const s of active) {
    const d = projectPt(s.destination.lon, s.destination.lat);
    branchNodes.set(`${s.destination.city}${s.destination.state}`, {
      x: d.x, y: d.y, label: s.destination.type === "JOBSITE" ? `${s.destination.city} (job site)` : s.destination.city,
    });
    const o = projectPt(s.origin.lon, s.origin.lat);
    originNodes.set(`${s.origin.city}${s.origin.state}`, { x: o.x, y: o.y });
  }

  const routes = active
    .map((s, i) => {
      const o = projectPt(s.origin.lon, s.origin.lat);
      const d = projectPt(s.destination.lon, s.destination.lat);
      const path = arcPath(o, d);
      const style = effectiveStyle(s.status, s.overlay);
      const pos = s.currentPosition ? projectPt(s.currentPosition.lon, s.currentPosition.lat) : null;
      const hot = activeId === s.id;
      const cls = `mpt-shipgroup${activeId && !hot ? " is-dim" : ""}${hot ? " is-hot" : ""}`;
      const delay = i * 0.09;
      return `<g class="${cls}" data-ship="${s.id}">
        <path class="mpt-route mpt-route-base mpt-route-draw" d="${path}" style="stroke:${style.color};animation-delay:${delay}s"/>
        <path class="mpt-route mpt-route-flow" d="${path}" style="stroke:${style.color}"/>
        ${pos ? beacon(pos.x, pos.y, style.color, style.glow, true) : ""}
        <text class="mpt-map-label" x="${(pos ?? d).x + 6}" y="${(pos ?? d).y - 6}">${escapeHtml(`${CARRIERS[s.carrier].label} · ${s.po?.poNumber ?? "Unmatched"}`)}</text>
      </g>`;
    })
    .join("");

  const origins = [...originNodes.values()]
    .map((n) => `<circle class="mpt-origin-dot" cx="${n.x}" cy="${n.y}" r="2.4"/>`)
    .join("");

  const branches = [...branchNodes.values()]
    .map(
      (n) => `<g class="mpt-node"><circle class="mpt-branch-dot" cx="${n.x}" cy="${n.y}" r="3.6"/>
        <text class="mpt-map-label" x="${n.x + 6}" y="${n.y + 3}" style="opacity:0.85">${escapeHtml(n.label)}</text></g>`,
    )
    .join("");

  return `<div class="mpt-map-wrap">
    <svg class="mpt-map" viewBox="${VIEWBOX}" role="img" aria-label="Inbound shipment network map">
      ${baseLayers()}
      ${routes}
      ${origins}
      ${branches}
    </svg>
    <div class="mpt-map-note">● position = last carrier scan (approximate)</div>
    ${legend()}
  </div>`;
}

function legend(): string {
  const items: Array<[string, string]> = [
    ["In Transit", "var(--mpt-in-transit)"],
    ["Out for Delivery", "var(--mpt-ofd)"],
    ["Delayed", "var(--mpt-delayed)"],
    ["Exception", "var(--mpt-exception)"],
  ];
  return `<div class="mpt-map-legend">${items
    .map(([l, c]) => `<span class="mpt-legend-item"><span class="mpt-legend-dot" style="background:${c}"></span>${l}</span>`)
    .join("")}</div>`;
}

/** Single-shipment route map for the detail page — labels always visible. */
export function renderRouteMap(s: Shipment): string {
  const o = projectPt(s.origin.lon, s.origin.lat);
  const d = projectPt(s.destination.lon, s.destination.lat);
  const path = arcPath(o, d);
  const style = effectiveStyle(s.status, s.overlay);
  const pos = s.currentPosition ? projectPt(s.currentPosition.lon, s.currentPosition.lat) : null;
  const posLabel = s.status === "DELIVERED"
    ? `Delivered · ${place(s.destination)}`
    : s.currentPosition
      ? `Last scan · ${place(s.currentPosition)} · ${relTime(s.lastScanAt!)}`
      : "Awaiting first scan";

  return `<div class="mpt-map-wrap">
    <svg class="mpt-map" viewBox="${VIEWBOX}" role="img" aria-label="Shipment route map">
      ${baseLayers()}
      <path class="mpt-route mpt-route-base mpt-route-draw" d="${path}" style="stroke:${style.color};opacity:0.85"/>
      <path class="mpt-route mpt-route-flow" d="${path}" style="stroke:${style.color};opacity:1"/>
      <circle class="mpt-origin-dot" cx="${o.x}" cy="${o.y}" r="3.4"/>
      <text class="mpt-map-label" x="${o.x + 6}" y="${o.y - 6}" style="opacity:1">${escapeHtml(place(s.origin))}</text>
      <circle class="mpt-branch-dot" cx="${d.x}" cy="${d.y}" r="4"/>
      <text class="mpt-map-label" x="${d.x + 7}" y="${d.y + 3}" style="opacity:1">${escapeHtml(s.destination.type === "JOBSITE" ? `${s.destination.city} (job site)` : `${s.destination.city} branch`)}</text>
      ${pos && s.status !== "DELIVERED" ? beacon(pos.x, pos.y, style.color, style.glow, true) : ""}
      ${pos && s.status !== "DELIVERED" ? `<text class="mpt-map-label" x="${pos.x + 7}" y="${pos.y + 14}" style="opacity:1;fill:${style.color}">${escapeHtml(posLabel)}</text>` : ""}
    </svg>
    <div class="mpt-map-note">${escapeHtml(posLabel)}</div>
  </div>`;
}
