# Visual enhancement — ten ideas, and the one that shipped

Brief was: make the tracker more visually appealing. Ten candidates, then the
highest-impact one implemented.

## The ten ideas

1. **Moving parcels along arcs** — animate a dot traveling origin→destination.
2. **Radar-ping beacons** — pulsing rings at each shipment's current position.
3. **Route draw-in** — arcs animate on with `stroke-dashoffset` at load.
4. **Distance-scaled curvature** — long-haul routes bow more than short hauls, so
   the map reads like flight paths, not ruler lines.
5. **Carrier-gradient arcs** — each route fades from carrier color to Tenexity blue.
6. **Linked brushing** — hovering a shipment (table *or* map) highlights its route
   in both and dims the rest.
7. **Branch inbound-load sizing** — branch dot radius scales with how much is
   arriving there.
8. **Delay/exception glow** — delayed routes pulse amber, exceptions red.
9. **Per-row scan sparkline** — a tiny progress trace inside each table row.
10. **Time-scrubber replay** — scrub a shipment's scans across the map timeline.

## What shipped: the animated, linked network map

Chosen because it's the single biggest "wow" *and* genuinely useful — it combines
ideas **6 (linked brushing) + 2 (beacons) + 3 (draw-in) + 4 (curvature) + 8
(delay/exception glow)** into one coherent surface:

- Routes **draw in** and then **flow** (marching-ants `stroke-dasharray`
  animation) in their status color.
- Each shipment's **current position pulses** as a beacon — amber when delayed,
  red on exception — so trouble is visible at a glance.
- Arc **curvature scales with distance**, so a Minnesota→Alabama haul bows more
  than a Charlotte→Knoxville hop.
- **Linked brushing**: hovering a row in the tracking queue lights up its route on
  the map (and vice-versa) while dimming every other route. Implemented by
  toggling classes directly on the SVG groups and table rows — no re-render, so
  the animations never restart.

Implementation: `src/ui/map.ts` (SVG build + `.mpt-shipgroup` groups),
`src/ui/app.ts` (`setHot()` for the cross-highlight), `src/ui/styles.css`
(`@keyframes mpt-flow / mpt-draw / mpt-ping`, `.is-hot` / `.is-dim`). Respects
`prefers-reduced-motion`.

Runners-up worth doing next: **#10 time-scrubber** on the detail page (replay a
shipment's journey), and **#7 branch load sizing** on the summary map (receiving
labor planning, which maps to the branch-manager persona).
