import type { Shipment, Tenant } from "../domain/types";
import { AppState, defaultState, StatusFilter } from "./state";
import { renderSummary } from "./summary";
import { renderDetail } from "./detail";
import { ICONS } from "./icons";
import { NOW } from "../data/demo";
import { escapeHtml } from "./format";

export interface TrackerData {
  tenant: Tenant;
  shipments: Shipment[];
}

/**
 * The tracker "app": owns state, renders into a root element, and wires all
 * interaction. Framework-free so it drops into a portal as a custom element.
 */
export class TrackerApp {
  private state: AppState = defaultState();

  constructor(
    private root: HTMLElement,
    private data: TrackerData,
  ) {}

  mount(): void {
    this.render();
  }

  private setState(patch: Partial<AppState>): void {
    this.state = { ...this.state, ...patch };
    this.render();
  }

  private header(): string {
    const t = this.data.tenant;
    const clock = NOW.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
    return `<header class="mpt-header">
      <div class="mpt-brand">
        <span class="mpt-logo">${ICONS.meridian}</span>
        <div>
          <div class="mpt-eyebrow">Meridian · Inbound PO Tracker</div>
          <h1>${escapeHtml(t.name)}</h1>
          <div class="mpt-tenant-meta">${escapeHtml(t.hqCity)} · ${t.branches.length} branches · ${escapeHtml(t.erp)} ERP</div>
        </div>
      </div>
      <div class="mpt-header-right">
        <div class="mpt-clock"><div class="mpt-live">Live</div><div>as of ${escapeHtml(clock)} ET</div></div>
      </div>
    </header>`;
  }

  private render(): void {
    const body =
      this.state.view === "detail" && this.state.selectedId
        ? renderDetail(this.byId(this.state.selectedId)!)
        : renderSummary(this.data.shipments, this.state);
    this.root.className = "mpt";
    this.root.innerHTML = this.header() + body;
    this.bind();
    if (this.state.view === "summary") this.restoreSearchFocus();
  }

  private byId(id: string): Shipment | undefined {
    return this.data.shipments.find((s) => s.id === id);
  }

  private restoreSearchFocus(): void {
    if (!this.searchWasFocused) return;
    const input = this.root.querySelector<HTMLInputElement>('[data-role="search"]');
    if (input) {
      input.focus();
      const v = input.value;
      input.setSelectionRange(v.length, v.length);
    }
  }

  private searchWasFocused = false;

  private bind(): void {
    const root = this.root;

    // Row / KPI / tab / back / copy clicks via delegation.
    root.onclick = (e) => {
      const el = e.target as HTMLElement;
      const back = el.closest('[data-role="back"]');
      if (back) return this.setState({ view: "summary", selectedId: null, hoveredId: null });

      const copy = el.closest<HTMLElement>('[data-role="copy"]');
      if (copy) {
        const text = copy.dataset.copy ?? "";
        navigator.clipboard?.writeText(text);
        copy.textContent = "Copied ✓";
        window.setTimeout(() => (copy.textContent = "Copy tracking #"), 1400);
        return;
      }

      const kpiEl = el.closest<HTMLElement>("[data-kpi]");
      if (kpiEl) {
        const key = kpiEl.dataset.kpi as StatusFilter;
        return this.setState({ statusFilter: this.state.statusFilter === key ? "ALL" : key });
      }

      const tab = el.closest<HTMLElement>("[data-status]");
      if (tab) return this.setState({ statusFilter: tab.dataset.status as StatusFilter });

      const rowLink = el.closest<HTMLElement>("[data-ship]");
      if (rowLink && !el.closest(".mpt-map")) {
        this.searchWasFocused = false;
        return this.setState({ view: "detail", selectedId: rowLink.dataset.ship!, hoveredId: null });
      }
      // Clicking a map route also opens the shipment.
      if (rowLink && el.closest(".mpt-map")) {
        this.searchWasFocused = false;
        return this.setState({ view: "detail", selectedId: rowLink.dataset.ship!, hoveredId: null });
      }
    };

    // Search input.
    const search = root.querySelector<HTMLInputElement>('[data-role="search"]');
    if (search) {
      search.oninput = () => {
        this.searchWasFocused = true;
        this.setState({ search: search.value });
      };
      search.onfocus = () => (this.searchWasFocused = true);
      search.onblur = () => (this.searchWasFocused = false);
    }

    // Linked brushing: hovering a row or a route highlights the pair, without
    // re-rendering (so the arc-draw and pulse animations don't restart).
    root.onmouseover = (e) => {
      const g = (e.target as HTMLElement).closest<HTMLElement>("[data-ship]");
      if (g) this.setHot(g.dataset.ship!);
    };
    root.onmouseout = (e) => {
      const g = (e.target as HTMLElement).closest<HTMLElement>("[data-ship]");
      const to = e.relatedTarget as HTMLElement | null;
      if (g && (!to || !to.closest?.("[data-ship]"))) this.setHot(null);
    };
  }

  private setHot(id: string | null): void {
    for (const grp of this.root.querySelectorAll<HTMLElement>(".mpt-shipgroup")) {
      const match = grp.dataset.ship === id;
      grp.classList.toggle("is-hot", match);
      grp.classList.toggle("is-dim", id !== null && !match);
    }
    for (const r of this.root.querySelectorAll<HTMLElement>(".mpt-row")) {
      r.classList.toggle("is-hot", r.dataset.ship === id);
    }
  }
}
