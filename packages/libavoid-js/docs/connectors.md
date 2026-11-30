# Connectors

A connector is a line between two ends that the router routes around shapes
and junctions. It is created with `Router.addConnector` and routed at the
next `Router.processTransaction`.

## Transactions

Changes (`add*`, `moveShape`, `moveJunction`, `delete`, routing parameters and
options, ...) are collected and applied together by
`router.processTransaction()`. It re-routes only the connectors affected by the
changes and calls their callbacks:

```js
conn.setCallback((c) => draw(c.displayRoute()));

router.moveShape(a, 10, 0);
router.moveShape(b, 0, 10);
router.processTransaction(); // one routing pass for both moves
```

A callback may delete connectors, including its own; a deleted connector's
callback is not called any more. Deleting the router from a callback throws.
If a callback throws, the other callbacks still run and
`processTransaction()` then throws the first error.

The callback receives the same `ConnRef` object it was registered on.
You can also read `ConnRef.displayRoute` directly after
`processTransaction()`.

## Connector ends

An end (`ConnEndLike`) is a free point `{ x, y }`, the pins of a shape
`{ shape, pin }` or a junction `{ junction }`, and can be changed later:

```js
const conn = router.addConnector({ x: 0, y: 0 }, { shape: b, pin: 1 });
conn.setDest({ x: 500, y: 300 });
```

To attach a connector to a shape, pass `{ shape, pin }`: the shape's bounds
would be read as a free point at their top-left corner.

After deleting a shape or junction that a connector is attached to, set that
end again with `setSource` or `setDest`. Until then, orthogonal routing can
leave the connector as a straight line (`hasValidRoute()` is false).

## Pins

Pins are the points on a shape where connectors attach. Their position is
given as a fraction of the shape's size by default, so they move and scale
with the shape:

```js
// Right and left middle of the shape, both in class 1.
a.addPin({ classId: 1, x: 1, y: 0.5, directions: Avoid.ConnDirFlag.ConnDirRight });
a.addPin({ classId: 1, x: 0, y: 0.5, directions: Avoid.ConnDirFlag.ConnDirLeft });

router.addConnector({ shape: a, pin: 1 }, { shape: b, pin: 1 });
```

When several pins share a class id, the router picks the best one for each
connector. Use `ShapeConnectionPin.setConnectionCost` to prefer some pins
and `ShapeConnectionPin.setExclusive` to allow only one connector per pin.
See `ShapePinOptions` for absolute offsets and insets.

## Junctions

A junction is a point where several connectors meet, e.g. to draw a
connection between more than two objects as a tree:

```js
const j = router.addJunction({ x: 200, y: 100 });
router.addConnector({ shape: a, pin: 1 }, { junction: j });
router.addConnector({ junction: j }, { shape: b, pin: 1 });
router.addConnector({ junction: j }, { shape: c, pin: 1 });
router.processTransaction();

// The router may suggest a better position for the junction.
router.moveJunction(j, j.recommendedPosition());
router.processTransaction();
```

Use `JunctionRef.setPositionFixed` to keep a junction where it is. The
recommended position of a junction next to a [fixed route](#fixed-routes) may
not move, because the router cannot extend that route.

## Fixed routes

A fixed route is not routed by the router, e.g. a route the user dragged into
place. `ConnRef.setFixedRoute` takes the points of the route:

```js
conn.setFixedRoute([
  { x: 0, y: 0 },
  { x: 0, y: 80 },
  { x: 200, y: 80 },
]);
router.processTransaction();

conn.clearFixedRoute(); // route automatically again
router.processTransaction();
```

While a route is fixed:

- `processTransaction()` neither re-routes nor moves it, and the connector's
  callback is not called. It may cross obstacles. Other connectors still take
  it into account, e.g. when they are nudged apart from it or re-routed
  because of `crossingPenalty`.
- `displayRoute()` may leave out points on a straight line with their
  neighbours, including points where the route doubles back.

The methods that fix a route differ in what happens to the ends:

| Method | Route | Ends |
| ------ | ----- | ---- |
| `setFixedRoute(points)` | the given points (at least 2) | become free points at the first and last point; shapes and junctions they used can be deleted |
| `setFixedExistingRoute()` | the current route | stay attached; the route does not follow them when they move |

`setFixedExistingRoute` needs a route, so call `processTransaction()` first;
it throws otherwise. It also throws for a route of a single point, which a
connector whose two ends use the same pin or junction can have.

`ConnRef.hasFixedRoute` tells whether a route is fixed. The fixed route
methods may be called from a connector callback.

## Route quality

Routing parameters and options apply to all connectors of the router, e.g.:

```js
router.setRoutingParameter(Avoid.RoutingParameter.shapeBufferDistance, 10);
router.setRoutingParameter(Avoid.RoutingParameter.segmentPenalty, 50);
router.setRoutingParameter(Avoid.RoutingParameter.crossingPenalty, 200);
```

`Router.routingParameter` and `Router.routingOption` return the current
values.

On a router created with `OrthogonalRouting`, alone or together with
`PolyLineRouting`, `segmentPenalty` must be positive: `setRoutingParameter`
throws a `RangeError` for 0, even if all its connectors are polyline.
