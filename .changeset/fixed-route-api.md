---
"@cp949/libavoid-js": minor
---

Add routing setting getters and fixed routes.

- `Router.routingParameter(parameter)` and `Router.routingOption(option)` return the current values. They throw a `TypeError` or `RangeError` for values that are not of the enum.
- `ConnRef.setFixedRoute(route)`, `setFixedExistingRoute()`, `hasFixedRoute()` and `clearFixedRoute()` keep a connector on a given route instead of routing it. `setFixedRoute` turns both ends into free points, so shapes and junctions they used can be deleted in the same transaction. `setFixedExistingRoute` keeps the ends attached and throws an `Error` if the connector has no route of at least 2 points.
- A fixed route stays as it is: libavoid is patched so that orthogonal nudging, `crossingPenalty`, `fixedSharedPathPenalty` and hyperedge improvement no longer change it, and so that polyline routing finds a route again after `clearFixedRoute()`.
