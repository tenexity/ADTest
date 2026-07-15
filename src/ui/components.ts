import type { CanonicalStatus, Shipment, StatusOverlay } from "../domain/types";
import { CARRIERS } from "../domain/carriers";
import { STATUS_ORDER, STATUS_STYLE, effectiveStyle, statusRank, OVERLAY_STYLE } from "../domain/status";
import { escapeHtml } from "./format";

export function statusChip(status: CanonicalStatus, overlay: StatusOverlay): string {
  const base = STATUS_STYLE[status];
  const overlayHtml = overlay
    ? `<span class="mpt-overlay-flag" style="background:${hexA(OVERLAY_STYLE[overlay].color, 0.16)};color:${OVERLAY_STYLE[overlay].color}">${OVERLAY_STYLE[overlay].label}</span>`
    : "";
  return `<span class="mpt-chip-wrap"><span class="mpt-chip" style="color:${base.color}">${base.label}</span>${overlayHtml}</span>`;
}

export function carrierBadge(shipment: Shipment): string {
  const c = CARRIERS[shipment.carrier];
  return `<span class="mpt-badge" style="background:${c.badgeBg};color:${c.badgeText}">${c.label}</span>`;
}

/** Transit progress 0..1 by status rank; delivered = full. */
export function progressOf(shipment: Shipment): number {
  if (shipment.status === "DELIVERED") return 1;
  const r = statusRank(shipment.status);
  return Math.max(0.06, r / (STATUS_ORDER.length - 1));
}

export function progressBar(shipment: Shipment): string {
  const pct = Math.round(progressOf(shipment) * 100);
  const color = effectiveStyle(shipment.status, shipment.overlay).color;
  return `<div class="mpt-progress" title="${pct}% of the way"><span style="width:${pct}%;background:${color}"></span></div>`;
}

export function iconCircle(icon: string, color?: string): string {
  const style = color ? ` style="background:${hexA(color, 0.14)};color:${color}"` : "";
  return `<span class="mpt-icon-circle"${style}>${icon}</span>`;
}

export function kpi(opts: {
  key: string;
  label: string;
  value: string | number;
  sub?: string;
  icon: string;
  color?: string;
  active?: boolean;
}): string {
  return `<button class="mpt-card mpt-kpi${opts.active ? " is-active" : ""}" data-kpi="${opts.key}" type="button">
    <span class="mpt-kpi-accent" style="background:${opts.color ?? "var(--mpt-blue)"}"></span>
    <span class="mpt-kpi-top">${iconCircle(opts.icon, opts.color)}<span class="mpt-kpi-label">${escapeHtml(opts.label)}</span></span>
    <div class="mpt-hero-num">${opts.value}</div>
    ${opts.sub ? `<div class="mpt-kpi-sub">${escapeHtml(opts.sub)}</div>` : ""}
  </button>`;
}

/** hex + alpha → rgba() string. */
export function hexA(hex: string, a: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}
