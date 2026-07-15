// The <meridian-po-tracker> custom element (PRD FR-9). Drops into a client
// e-commerce portal as a single tag. Styles are namespaced under .mpt and use
// light DOM so the host can theme via the exposed CSS custom properties.
import "./theme/tokens.css";
import "./ui/styles.css";
import { TrackerApp, type TrackerData } from "./ui/app";
import { SHIPMENTS, TENANT } from "./data/demo";

export class MeridianPoTracker extends HTMLElement {
  private app?: TrackerApp;

  connectedCallback(): void {
    // In production, data arrives via the portal session token → scoped API.
    // For the demo we mount the bundled Crestline dataset.
    const data: TrackerData = { tenant: TENANT, shipments: SHIPMENTS };
    this.app = new TrackerApp(this, data);
    this.app.mount();
  }
}

if (!customElements.get("meridian-po-tracker")) {
  customElements.define("meridian-po-tracker", MeridianPoTracker);
}

export { TrackerApp };
