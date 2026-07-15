import type { Shipment } from "../domain/types";
import { CARRIERS } from "../domain/carriers";
import { carrierBadge, hexA, progressBar, statusChip } from "./components";
import { effectiveStyle } from "../domain/status";
import { renderRouteMap } from "./map";
import { ICONS } from "./icons";
import { dateTime, escapeHtml, etaLabel, money2, place, relTime } from "./format";

function fact(k: string, v: string): string {
  return `<div class="mpt-fact"><div class="mpt-fact-k">${escapeHtml(k)}</div><div class="mpt-fact-v">${v}</div></div>`;
}

function timeline(s: Shipment): string {
  const items = s.packages[0].scanEvents
    .map(
      (e, i) => `<li class="mpt-tl-item${i === 0 ? " is-latest" : ""}">
        <span class="mpt-tl-dot"></span>
        <div class="mpt-tl-desc">${escapeHtml(e.rawDescription)}</div>
        <div class="mpt-tl-meta">${escapeHtml(place(e.location))} · ${escapeHtml(dateTime(e.timestamp))} · ${escapeHtml(relTime(e.timestamp))}</div>
      </li>`,
    )
    .join("");
  return `<ul class="mpt-timeline">${items}</ul>`;
}

function highlightSnippet(snippet: string, tokens: string[]): string {
  let html = escapeHtml(snippet);
  for (const t of tokens) {
    if (!t) continue;
    // Allow the carrier's own spacing between characters (e.g. "9405 5118 …").
    const pattern = t.split("").map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s?");
    html = html.replace(new RegExp(pattern, "gi"), (m) => `<mark>${m}</mark>`);
  }
  return html;
}

function packagesBlock(s: Shipment): string {
  if (s.packages.length <= 1) return "";
  const rows = s.packages
    .map(
      (p, i) => `<tr><td>Carton ${i + 1}</td><td class="mpt-track">${escapeHtml(p.trackingNumber)}</td><td>${statusChip(p.status, p.overlay)}</td></tr>`,
    )
    .join("");
  return `<section class="mpt-card mpt-panel">
    <div class="mpt-eyebrow">Multi-carton group</div><h3 style="font-size:16px;margin:2px 0 12px">${s.packages.length} packages · group status = least-advanced carton</h3>
    <table class="mpt-lines"><tbody>${rows}</tbody></table>
  </section>`;
}

function poBlock(s: Shipment): string {
  if (!s.po) {
    return `<section class="mpt-card mpt-panel">
      <div class="mpt-eyebrow">Purchase order</div>
      <div class="mpt-unmatched-banner" style="margin-top:12px">
        ${ICONS.alert}
        <div style="flex:1"><b>Unmatched shipment.</b> <span class="mpt-muted">No PO number was found in the source email. It still appears here so it isn't lost — link it to teach the matcher.</span></div>
        <button class="mpt-btn" type="button">Link to PO…</button>
      </div>
    </section>`;
  }
  const lines = s.po.lines
    .map((l) => `<tr><td class="mpt-track">${escapeHtml(l.item)}</td><td>${escapeHtml(l.description)}</td><td class="num">${l.qty} ${escapeHtml(l.unit)}</td></tr>`)
    .join("");
  const promiseBreached = new Date(s.currentEta) > new Date(s.po.promiseDate);
  return `<section class="mpt-card mpt-panel">
    <div class="mpt-panel-head"><div><div class="mpt-eyebrow">Purchase order</div><h3 style="font-size:18px">${escapeHtml(s.po.poNumber)}</h3></div>
      <div style="text-align:right"><div class="mpt-fact-k">PO value</div><div style="font-family:var(--mpt-title);font-size:18px">${money2(s.po.value)}</div></div>
    </div>
    <div class="mpt-facts" style="grid-template-columns:repeat(3,1fr)">
      ${fact("Vendor", escapeHtml(s.po.vendorName))}
      ${fact("Promise date", `${etaLabel(s.po.promiseDate)}${promiseBreached ? ' <span class="mpt-overlay-flag" style="background:' + hexA("#F59E0B", 0.16) + ';color:#F59E0B">breached</span>' : ""}`)}
      ${fact("Branch", escapeHtml(place(s.destination)))}
    </div>
    <table class="mpt-lines" style="margin-top:6px">
      <thead><tr><th>Item</th><th>Description</th><th class="num">Ordered</th></tr></thead>
      <tbody>${lines}</tbody>
    </table>
  </section>`;
}

function emailBlock(s: Shipment): string {
  const tokens = [...s.packages.map((p) => p.trackingNumber), s.po?.poNumber ?? ""];
  const conf = Math.round(s.email.confidence * 100);
  const confColor = s.email.confidence >= 0.85 ? "#22c55e" : s.email.confidence >= 0.6 ? "#f59e0b" : "#ef4444";
  const signals = (s.matchSignals.length ? s.matchSignals : ["No corroborating PO signal — routed to review queue"])
    .map((sig) => `<div class="mpt-signal">${ICONS.checkCircle}${escapeHtml(sig)}</div>`)
    .join("");
  return `<section class="mpt-card mpt-email">
    <div class="mpt-eyebrow">Source email · audit trail</div>
    <h3 style="font-size:15px;margin:6px 0 12px">Why this shipment exists</h3>
    <div class="mpt-email-row">From <b>${escapeHtml(s.email.sender)}</b> to <b>${escapeHtml(s.email.mailbox)}</b></div>
    <div class="mpt-email-row">Subject: <b>${escapeHtml(s.email.subject)}</b></div>
    <div class="mpt-email-row">Received ${escapeHtml(dateTime(s.email.receivedAt))} · ${escapeHtml(relTime(s.email.receivedAt))} · msg ${escapeHtml(s.email.messageId)}</div>
    <div class="mpt-email-snip">${highlightSnippet(s.email.snippet, tokens)}</div>
    <div class="mpt-confbar">
      <span class="mpt-fact-k">Extraction confidence</span>
      <div class="mpt-progress"><span style="width:${conf}%;background:${confColor}"></span></div>
      <b style="color:${confColor}">${conf}%</b>
    </div>
    <div class="mpt-match-signals">${signals}</div>
  </section>`;
}

export function renderDetail(s: Shipment): string {
  const c = CARRIERS[s.carrier];
  const style = effectiveStyle(s.status, s.overlay);
  const slip = new Date(s.currentEta) > new Date(s.originalEta);
  const transitDays = ((new Date(s.lastScanAt ?? s.shipDate).getTime() - new Date(s.shipDate).getTime()) / 86400_000);

  return `
  <button class="mpt-back" data-role="back" type="button">${ICONS.arrowLeft} Back to tracking queue</button>
  <div class="mpt-detail-head">
    <div>
      <div class="mpt-eyebrow">${escapeHtml(s.po?.vendorName ?? "Unmatched shipment")}</div>
      <h1>${s.po ? escapeHtml(s.po.poNumber) : "No PO"} <span style="color:var(--mpt-text-3);font-size:18px">·</span> ${carrierBadge(s)}</h1>
      <div class="mpt-tenant-meta">${statusChip(s.status, s.overlay)} <span class="mpt-track" style="margin-left:8px">${escapeHtml(s.packages[0].trackingNumber)}</span></div>
    </div>
    <div style="display:flex;gap:10px;align-items:center">
      <button class="mpt-btn ghost" type="button" data-role="copy" data-copy="${escapeHtml(s.packages[0].trackingNumber)}">Copy tracking #</button>
      <a class="mpt-btn" href="${c.trackingUrl(s.packages[0].trackingNumber)}" target="_blank" rel="noopener">Open in ${c.label} ${ICONS.ext}</a>
    </div>
  </div>

  <div class="mpt-detail-grid">
    <div class="mpt-detail-col">
      <section class="mpt-card mpt-panel">
        <div class="mpt-panel-head"><div><div class="mpt-eyebrow">Route</div><h2 style="font-size:18px">${escapeHtml(place(s.origin))} → ${escapeHtml(s.destination.city)}</h2></div></div>
        ${renderRouteMap(s)}
      </section>
      ${poBlock(s)}
      ${packagesBlock(s)}
      <section class="mpt-card mpt-panel">
        <div class="mpt-eyebrow">Carrier scan history</div>
        <h3 style="font-size:16px;margin:4px 0 10px">${s.packages[0].scanEvents.length} events · ${escapeHtml(s.serviceLevel)}</h3>
        ${timeline(s)}
      </section>
    </div>

    <div class="mpt-detail-col">
      <section class="mpt-card mpt-eta-card">
        <div class="mpt-panel-head"><div class="mpt-eyebrow">Delivery</div><div class="mpt-live" style="color:${style.color}">${escapeHtml(style.label)}</div></div>
        <div class="mpt-eta-big" style="color:${style.color}">${etaLabel(s.currentEta)}</div>
        ${slip ? `<div class="mpt-eta-slip">${ICONS.clock} ETA slipped from ${escapeHtml(etaLabel(s.originalEta))}</div>` : `<div class="mpt-kpi-sub">On original commitment (${escapeHtml(etaLabel(s.originalEta))})</div>`}
        <div style="margin-top:14px">${progressBar(s)}</div>
      </section>

      <section class="mpt-card mpt-panel">
        <div class="mpt-eyebrow">Shipment facts</div>
        <div class="mpt-facts" style="margin-top:8px">
          ${fact("Carrier service", escapeHtml(s.serviceLevel))}
          ${fact("Pieces", `${s.pieces}`)}
          ${fact("Weight", `${s.weightLbs.toLocaleString()} lb`)}
          ${fact("Ship date", escapeHtml(dateTime(s.shipDate)))}
          ${fact("Days in transit", transitDays.toFixed(1))}
          ${fact("Destination", `${escapeHtml(place(s.destination))} <span class="mpt-faint">(${s.destination.type === "JOBSITE" ? "job site" : "branch"})</span>`)}
        </div>
      </section>

      ${emailBlock(s)}
    </div>
  </div>`;
}
