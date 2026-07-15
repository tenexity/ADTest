export type StatusFilter =
  | "ALL"
  | "IN_TRANSIT"
  | "OUT_FOR_DELIVERY"
  | "DELAYED"
  | "EXCEPTION"
  | "DELIVERED"
  | "UNMATCHED";

export interface AppState {
  view: "summary" | "detail";
  selectedId: string | null;
  hoveredId: string | null;
  search: string;
  statusFilter: StatusFilter;
}

export function defaultState(): AppState {
  return { view: "summary", selectedId: null, hoveredId: null, search: "", statusFilter: "ALL" };
}
