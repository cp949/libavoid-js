---
"@cp949/libavoid-js": minor
---

Fix module aborts and a hang found by seeded random operation tests.

- `Router.setRoutingParameter` throws a `RangeError` for a `segmentPenalty` of 0 on a router created with `OrthogonalRouting`, alone or together with `PolyLineRouting`. libavoid asserted when it routed an orthogonal connector with it. On a router with both flags, 0 was accepted before and worked as long as all connectors were polyline; it is now rejected there too. Routers with only `PolyLineRouting` still accept 0.
- Polyline routing with `crossingPenalty` or `fixedSharedPathPenalty` no longer aborts when another connector's checkpoint lies exactly on a diagonal route segment whose ends are not shape corners, e.g. one that starts at a junction or shape pin.
- Orthogonal routing no longer aborts on obstacles of zero width or height: line-shaped shapes, and fixed junctions when `idealNudgingDistance` is 0. `routingBox()` of such an obstacle is widened to the nearest doubles in that direction.
- Orthogonal nudging no longer aborts when a connector's route runs alongside itself (e.g. through checkpoints) with `nudgeSharedPathsWithCommonEndPoint` turned off.
- `processTransaction()` no longer hangs or aborts for a connector with checkpoints whose two ends are the same junction. The hyperedge improvement leaves such a connector out.
- `Router.setRoutingOption` throws a `TypeError` when `value` is not a boolean, including a missing value. Before, any value was converted by truthiness, so `"false"` turned an option on.
