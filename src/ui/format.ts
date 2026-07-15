import { NOW } from "../data/demo";

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
}

export function money(n: number): string {
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}

export function money2(n: number): string {
  return n.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

const DAY = 86400_000;

/** "Today", "Tomorrow", "Mon Jul 14", relative to the demo's NOW. */
export function etaLabel(isoDate: string): string {
  const d = new Date(isoDate + (isoDate.length === 10 ? "T00:00:00Z" : ""));
  const today = new Date(NOW.toISOString().slice(0, 10) + "T00:00:00Z");
  const diff = Math.round((d.getTime() - today.getTime()) / DAY);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  const opts: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" };
  return d.toLocaleDateString("en-US", opts);
}

/** "3h ago", "2d ago" relative to NOW. */
export function relTime(iso: string): string {
  const ms = NOW.getTime() - new Date(iso).getTime();
  const mins = Math.round(ms / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

export function dateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York",
  }) + " ET";
}

export function place(g: { city: string; state: string } | null): string {
  return g ? `${g.city}, ${g.state}` : "—";
}
