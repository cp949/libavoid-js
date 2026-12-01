/**
 * libavoid-js: object-avoiding connector routing for diagrams.
 */
// Public API of libavoid-js. Keep in sync with src/api.js;
// test/types.test-d.ts type-checks typical usage and test/surface.test.mjs
// checks that every method listed here exists at runtime.
//
// Convention for doc comments:
//  - The description says what the member does and how to use it, in terms of
//    this API. Don't assume the reader knows libavoid (C++).
//  - Constraints the caller must respect belong in the description, even when
//    they come from libavoid. Errors this API throws go in `@throws`.
//  - Everything about the C++ side goes in a final `@remarks` paragraph that
//    starts with "libavoid:": the libavoid function or class it maps to,
//    differences from libavoid, where a restriction comes from, behaviour
//    that only matters to someone reading libavoid's code or documentation.
//    Leave it out when the member maps to the libavoid member of the same
//    name and there is nothing else to say.
/// <reference lib="esnext.disposable" />

declare const enumBrand: unique symbol;

/**
 * A value of the enum `Name`, e.g. `Avoid.RoutingParameter.shapeBufferDistance`.
 * At runtime it is a plain number; the brand only lets TypeScript catch values
 * of the wrong enum. Methods with enum parameters throw a TypeError for
 * non-numbers and a RangeError for numbers that are not a value of the enum.
 */
export type EnumValue<Name extends string> = number & { readonly [enumBrand]: Name };

type NumberEnum<Name extends string, Keys extends string> = {
  readonly [K in Keys]: EnumValue<Name>;
};

// ---------------------------------------------------------------------------
// Enums

export type RouterFlagValue = EnumValue<"RouterFlag">;
export type RouterFlagEnum = NumberEnum<"RouterFlag", "PolyLineRouting" | "OrthogonalRouting">;

export type RoutingParameterValue = EnumValue<"RoutingParameter">;
export type RoutingParameterEnum = NumberEnum<
  "RoutingParameter",
  | "segmentPenalty"
  | "anglePenalty"
  | "crossingPenalty"
  | "clusterCrossingPenalty"
  | "fixedSharedPathPenalty"
  | "portDirectionPenalty"
  | "shapeBufferDistance"
  | "idealNudgingDistance"
  | "reverseDirectionPenalty"
>;

export type RoutingOptionValue = EnumValue<"RoutingOption">;
export type RoutingOptionEnum = NumberEnum<
  "RoutingOption",
  | "nudgeOrthogonalSegmentsConnectedToShapes"
  | "improveHyperedgeRoutesMovingJunctions"
  | "penaliseOrthogonalSharedPathsAtConnEnds"
  | "nudgeOrthogonalTouchingColinearSegments"
  | "performUnifyingNudgingPreprocessingStep"
  | "improveHyperedgeRoutesMovingAddingAndDeletingJunctions"
  | "nudgeSharedPathsWithCommonEndPoint"
>;

export type ConnTypeValue = EnumValue<"ConnType">;
export type ConnTypeEnum = NumberEnum<"ConnType", "ConnType_None" | "ConnType_PolyLine" | "ConnType_Orthogonal">;

export type ConnDirFlagValue = EnumValue<"ConnDirFlag">;
export type ConnDirFlagEnum = NumberEnum<
  "ConnDirFlag",
  "ConnDirNone" | "ConnDirUp" | "ConnDirDown" | "ConnDirLeft" | "ConnDirRight" | "ConnDirAll"
>;

/**
 * Bitwise OR of ConnDirFlag values, e.g.
 * `Avoid.ConnDirFlag.ConnDirUp | Avoid.ConnDirFlag.ConnDirDown`.
 */
export type ConnDirFlags = number;

// ---------------------------------------------------------------------------
// Geometry values

/** Any object with numeric `x` and `y` (e.g. a Point, DOMPoint, sprotty Point). */
export interface PointLike {
  readonly x: number;
  readonly y: number;
}

/**
 * Any object with a top-left corner and a size (e.g. a Rect, DOMRect, sprotty
 * Bounds, ELK node).
 *
 * @remarks libavoid: its `Rectangle(centre, width, height)` constructor takes
 * the centre; this API always takes the top-left corner. To convert a
 * centre-based rectangle: `{ x: cx - w / 2, y: cy - h / 2, width: w, height: h }`.
 */
export interface RectLike {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * A point.
 *
 * @remarks libavoid: `Point`, without its internal `id`/`vn` fields.
 */
export interface Point {
  readonly x: number;
  readonly y: number;
  /**
   * Compares with another point. Without `epsilon`, both coordinates must be
   * exactly equal; with `epsilon`, each must differ by less than `epsilon`.
   *
   * @remarks libavoid: `Point::operator==` without `epsilon`, `Point::equals`
   * with it.
   */
  equals(other: PointLike, epsilon?: number): boolean;
}
export interface PointConstructor {
  new (x: number, y: number): Point;
  readonly prototype: Point;
}

/**
 * An axis-aligned rectangle: top-left corner plus size, like DOMRect.
 *
 * @remarks libavoid: replaces `Box`. `x`/`y` correspond to `Box.min`,
 * `right`/`bottom` to `Box.max`. `x + width` may differ from `Box.max.x` in
 * the last bit.
 */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** As in DOMRect, the edges also hold for a negative width/height. */
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}
export interface RectConstructor {
  new (x: number, y: number, width: number, height: number): Rect;
  readonly prototype: Rect;
}

// ---------------------------------------------------------------------------
// Handles to objects in the wasm module

/**
 * Methods of every object that lives in the wasm module (router, shapes,
 * junctions, connectors, pins). This memory is not garbage collected, but the
 * router owns everything added to it: only the router needs delete() (or a
 * `using` declaration), and it frees all of it.
 */
export interface Handle {
  /**
   * For the router: frees it and everything added to it. For other objects:
   * removes the object. Shapes, junctions and connectors are removed through
   * their router, like `router.deleteShape(shape)`, with the same
   * restrictions; a pin is removed from its shape or junction immediately.
   * Everything the object owns goes with it. Using the object afterwards
   * throws.
   *
   * After the module aborted, delete() only marks the object and everything
   * it owns as deleted, without calling into the module; see
   * `Avoid.abortReason`.
   */
  delete(): void;
  /** Same as delete(), for `using` declarations. */
  [Symbol.dispose](): void;
  /**
   * True once the object was freed, whether by its own delete() or by
   * deleting its owner (e.g. a pin's shape, or the router).
   */
  isDeleted(): boolean;
  /** True if both handles refer to the same object. */
  isAliasOf(other: Handle): boolean;
}

/** Options of the `add*` methods. */
export interface AddOptions {
  /**
   * Id of the new object, returned by its `id()`: 0 (the default) assigns a
   * new unique id, otherwise an integer up to 2^31 - 1 that no other shape,
   * junction or connector of the router uses. A deleted shape or junction
   * keeps its id until the next processTransaction(). The add* method throws
   * for an id that is out of range or in use.
   */
  readonly id?: number;
}

// ---------------------------------------------------------------------------
// Router

/**
 * Routes connectors around obstacles (shapes and junctions). Owns everything
 * added to it; `router.delete()` frees all of it.
 *
 * Changes (adding, moving and deleting objects, changing settings) are
 * collected and applied together by processTransaction(), which then
 * re-routes the affected connectors.
 */
export interface Router extends Handle {
  /**
   * Applies all changes made since the last call and re-routes the affected
   * connectors, calling their callbacks (see `ConnRef.setCallback`).
   *
   * @returns False if there was nothing to do: no objects were added, moved
   *   or deleted and no settings were changed since the last call.
   * @throws The first error a connector callback threw, after all changes were
   *   applied and the remaining callbacks ran. Further errors are logged with
   *   `console.error`.
   */
  processTransaction(): boolean;
  /**
   * Prints statistics about the router's internal visibility graph (numbers
   * of shapes, vertices and edges) to stdout, which is the console in a
   * browser. For debugging.
   */
  printInfo(): void;
  /**
   * Sets a numeric routing parameter. Parameters are either distances, such
   * as `shapeBufferDistance` (the space kept between connectors and shapes),
   * or penalties, such as `segmentPenalty` (a cost added for every bend, so
   * that routes with fewer bends are preferred). 0 turns a penalty off; a
   * negative value picks a sensible default. Takes effect at the next
   * processTransaction().
   *
   * On a router created with `OrthogonalRouting`, alone or together with
   * `PolyLineRouting`, `segmentPenalty` cannot be 0, even if all its
   * connectors are polyline: orthogonal routing needs a bend penalty. Use a
   * small positive value instead.
   *
   * @throws TypeError or RangeError if `parameter` is not a RoutingParameter
   *   value or `value` is not a finite number.
   * @throws RangeError if `parameter` is `segmentPenalty`, `value` is 0 and
   *   the router supports orthogonal routing.
   * @remarks libavoid: each parameter, with its default, is documented on
   * libavoid's `RoutingParameter` enum. libavoid asserts (and aborts the
   * module) when it routes an orthogonal connector with a `segmentPenalty`
   * of 0.
   */
  setRoutingParameter(parameter: RoutingParameterValue, value: number): void;
  /**
   * Turns a routing option on or off. Takes effect at the next
   * processTransaction().
   *
   * @throws TypeError or RangeError if `option` is not a RoutingOption value.
   * @throws TypeError if `value` is not a boolean (e.g. missing, 0 or
   *   `"false"`).
   * @throws Error when turning on
   *   `improveHyperedgeRoutesMovingAddingAndDeletingJunctions`, which is not
   *   supported: libavoid would add and delete junctions and connectors that
   *   the JS objects know nothing about.
   * @remarks libavoid: each option, with its default, is documented on
   * libavoid's `RoutingOption` enum.
   */
  setRoutingOption(option: RoutingOptionValue, value: boolean): void;
  /**
   * The value of a routing parameter: the one set by setRoutingParameter(), or
   * the default. After setting a negative value, this is the default it picked.
   *
   * @throws TypeError or RangeError if `parameter` is not a RoutingParameter
   *   value.
   */
  routingParameter(parameter: RoutingParameterValue): number;
  /**
   * Whether a routing option is on.
   *
   * @throws TypeError or RangeError if `option` is not a RoutingOption value.
   */
  routingOption(option: RoutingOptionValue): boolean;

  /**
   * Adds a shape that connectors are routed around: a rectangle (top-left
   * corner + size) or a polygon of at least 3 points. Connectors attach to a
   * shape through its pins (`shape.addPin`). Takes effect at the next
   * processTransaction().
   *
   * A polygon must be convex, with its points in clockwise order on screen
   * (y pointing down), like the corners of a rectangle listed top-left,
   * top-right, bottom-right, bottom-left. This is not checked: other
   * polygons give wrong routes, e.g. polyline routes straight through the
   * shape.
   *
   * @throws RangeError if a polygon has fewer than 3 points.
   * @remarks libavoid: `new ShapeRef(router, polygon, id)`; a rectangle is
   * passed as a 4-point polygon in this orientation, starting at the
   * top-right corner. The polygon rule comes from libavoid's `inPoly()`,
   * which decides whether a point lies inside a shape and only works for
   * convex polygons in this orientation.
   */
  addShape(shape: RectLike | readonly PointLike[], options?: AddOptions): ShapeRef;
  /**
   * Moves or resizes the shape to a new rectangle or polygon. The number of
   * points cannot change (a rectangle has 4): to change it, delete the shape
   * and add a new one. A polygon must be convex and in clockwise order, as
   * for addShape(). Takes effect at the next processTransaction().
   *
   * @throws RangeError if the number of points differs from the shape's.
   * @remarks libavoid: `Router::moveShape(shape, polygon)`. The restriction on
   * the number of points comes from libavoid.
   */
  moveShape(shape: ShapeRef, newShape: RectLike | readonly PointLike[]): void;
  /** Moves the shape by `dx`, `dy`. Takes effect at the next processTransaction(). */
  moveShape(shape: ShapeRef, dx: number, dy: number): void;
  /**
   * Removes the shape and its pins at the next processTransaction(). A shape
   * cannot be removed in the transaction that added it: call
   * processTransaction() first. The same holds for a shape that a connector
   * end was attached to since the last processTransaction().
   *
   * Set the ends of connectors that were attached to the shape again with
   * `setSource` or `setDest`. Until then, orthogonal routing can leave such a
   * connector as a straight line (`hasValidRoute()` is false).
   *
   * @throws Error if the shape was added in the current transaction, or a
   *   connector end set in it uses the shape.
   * @remarks libavoid: the restriction comes from libavoid, which asserts
   * (and aborts the module) in that case.
   */
  deleteShape(shape: ShapeRef): void;

  /**
   * Adds a junction: a point where several connectors meet, e.g. to draw a
   * connection between more than two objects (a hyperedge) as a tree.
   * Connectors attach to it with `{junction}`. Takes effect at the next
   * processTransaction().
   *
   * @remarks libavoid: `new JunctionRef(router, position, id)`.
   */
  addJunction(position: PointLike, options?: AddOptions): JunctionRef;
  /** Moves the junction to `position`. Takes effect at the next processTransaction(). */
  moveJunction(junction: JunctionRef, position: PointLike): void;
  /** Moves the junction by `dx`, `dy`. Takes effect at the next processTransaction(). */
  moveJunction(junction: JunctionRef, dx: number, dy: number): void;
  /**
   * Removes the junction and its pins at the next processTransaction(). Like
   * a shape, a junction cannot be removed in the transaction that added it or
   * attached a connector end to it. As for a shape, set the ends of
   * connectors that were attached to it again.
   *
   * @throws Error if the junction was added in the current transaction, or a
   *   connector end set in it uses the junction.
   */
  deleteJunction(junction: JunctionRef): void;

  /**
   * Adds a connector between two ends, routed at the next
   * processTransaction(). An end is a free point `{x, y}`, a class of a
   * shape's pins `{shape, pin}` or a junction `{junction}`. The connector is
   * routed as a polyline if the router supports polyline routing, otherwise
   * orthogonally; see `ConnRef.setRoutingType`.
   *
   * @remarks libavoid: `new ConnRef(router, id)` followed by
   * `setSourceEndpoint` and `setDestEndpoint`.
   */
  addConnector(source: ConnEndLike, destination: ConnEndLike, options?: AddOptions): ConnRef;
  /** Removes the connector. */
  deleteConnector(connector: ConnRef): void;
}
export interface RouterConstructor {
  /**
   * @param flags The routing types the router supports, as a bitwise OR of
   *   RouterFlag values, e.g.
   *   `Avoid.RouterFlag.PolyLineRouting | Avoid.RouterFlag.OrthogonalRouting`.
   *   Each connector is routed with one of them (`ConnRef.setRoutingType`).
   * @throws RangeError unless `flags` is 1, 2 or 3 (at least one RouterFlag).
   */
  new (flags: number): Router;
  readonly prototype: Router;
}

// ---------------------------------------------------------------------------
// Obstacles

/** An object connectors are routed around: a ShapeRef or a JunctionRef. */
export interface Obstacle extends Handle {
  /** The unique id: `options.id` given when it was added, or one assigned by the router. */
  id(): number;
  /** The obstacle's polygon, as a new array. */
  polygon(): Point[];
  /** The centre of the shape's routing box, or the junction's position. */
  position(): Point;
  /**
   * Bounding box of the polygon grown by the router's `shapeBufferDistance`,
   * i.e. the area connectors are routed around.
   *
   * @remarks libavoid: a box of zero width or height, e.g. of a line-shaped
   * shape, is widened to the nearest doubles on both sides in that direction
   * by a patch (`tools/patches/`), because orthogonal routing cannot handle
   * zero-extent obstacles.
   */
  routingBox(): Rect;
}

/**
 * Options of `ShapeRef.addPin`.
 *
 * @remarks libavoid: the arguments of the 7-argument `ShapeConnectionPin`
 * constructor.
 */
export interface ShapePinOptions {
  /**
   * Pin class id (≥ 1). Connectors attach to a class with
   * `{shape, pin: classId}`. If several pins of the shape share the class, the
   * router picks the best one for each connector.
   */
  readonly classId: number;
  /** Offset from the left side: a fraction of the width if `proportional`. */
  readonly x: number;
  /** Offset from the top side: a fraction of the height if `proportional`. */
  readonly y: number;
  /** Default true. If false, `x`/`y` are absolute offsets. */
  readonly proportional?: boolean;
  /** Distance to move the pin inside the shape. Default 0. */
  readonly insideOffset?: number;
  /** Directions connectors may leave in. Default ConnDirAll. */
  readonly directions?: ConnDirFlags;
}

/** A shape (rectangle or polygon) that connectors are routed around. Created by `router.addShape`. */
export interface ShapeRef extends Obstacle {
  /**
   * Adds a connection pin: a point on the shape that connectors can attach
   * to. The pin moves with the shape and is deleted with it.
   */
  addPin(pin: ShapePinOptions): ShapeConnectionPin;
}

/** A point where several connectors meet. Created by `router.addJunction`. */
export interface JunctionRef extends Obstacle {
  /**
   * Sets whether the junction's position is fixed. If it is not (the
   * default), the router may suggest a better position while improving
   * hyperedge routes; see recommendedPosition(). Takes effect at the next
   * processTransaction().
   */
  setPositionFixed(fixed: boolean): void;
  /** Whether the junction's position is fixed; see setPositionFixed(). */
  positionFixed(): boolean;
  /**
   * The position the router suggests for the junction after improving the
   * routes of its connectors, which it does when the
   * `improveHyperedgeRoutesMovingJunctions` option is on (the default).
   * The junction itself is not moved: use `router.moveJunction` to apply the
   * suggestion. Meaningful after processTransaction(). For a junction next to
   * a fixed route (see `ConnRef.setFixedRoute`), it may stay at the current
   * position, because the router cannot extend that route.
   */
  recommendedPosition(): Point;
}

/** Created only through the router: `router.addShape`, `router.addJunction`. */
export type ObstacleConstructor<T extends Obstacle = Obstacle> = (abstract new () => T) & {
  readonly prototype: T;
};

// ---------------------------------------------------------------------------
// Connectors

/** A free connector end at a point. */
export interface PointEnd extends PointLike {
  /** Directions the connector may leave/enter in. Default ConnDirAll. */
  readonly directions?: ConnDirFlags;
}
/** A connector end attached to a shape's connection pins of a class. */
export interface PinEnd {
  readonly shape: ShapeRef;
  /** Pin class id given to `shape.addPin`. */
  readonly pin: number;
}
/** A connector end attached to a junction. */
export interface JunctionEnd {
  readonly junction: JunctionRef;
}
/**
 * A connector end. Note that a RectLike is also a PointEnd (its top-left
 * corner): pass `{shape, pin}` to attach to a shape.
 */
export type ConnEndLike = PointEnd | PinEnd | JunctionEnd;

/** A point a route must pass through. */
export interface CheckpointLike extends PointLike {
  /** Directions in which the route may arrive at the point. Default ConnDirAll. */
  readonly arrival?: ConnDirFlags;
  /** Directions in which the route may leave the point. Default ConnDirAll. */
  readonly departure?: ConnDirFlags;
}
/** A checkpoint as returned by `ConnRef.routingCheckpoints`, with defaults filled in. */
export interface Checkpoint {
  readonly x: number;
  readonly y: number;
  readonly arrival: ConnDirFlags;
  readonly departure: ConnDirFlags;
}

/**
 * Called after the connector was re-routed during processTransaction, with
 * the same ConnRef object the callback was registered on.
 */
export type ConnRefCallback = (connector: ConnRef) => void;

/** A connector between two ends, routed around obstacles. Created by `router.addConnector`. */
export interface ConnRef extends Handle {
  /** The unique id: `options.id` given when it was added, or one assigned by the router. */
  id(): number;
  /** Changes the source end. Takes effect at the next processTransaction(). */
  setSource(end: ConnEndLike): void;
  /** Changes the destination end. Takes effect at the next processTransaction(). */
  setDest(end: ConnEndLike): void;
  /**
   * The current route from source to destination, as a new array. Updated by
   * processTransaction().
   */
  displayRoute(): Point[];
  /**
   * Sets points the route must pass through, in order. A checkpoint inside an
   * obstacle is skipped. Replaces the previous checkpoints; pass `[]` to
   * remove them. Takes effect at the next processTransaction().
   */
  setRoutingCheckpoints(checkpoints: readonly CheckpointLike[]): void;
  /** The checkpoints given to setRoutingCheckpoints(), with defaults filled in. */
  routingCheckpoints(): Checkpoint[];
  /**
   * Sets a function called each time processTransaction() re-routes this
   * connector, e.g. to redraw it. Replaces the previous callback.
   *
   * A callback may delete connectors, including its own: a deleted connector's
   * callback is not called any more. Deleting the router from a callback
   * throws. An error thrown by a callback is rethrown by processTransaction().
   */
  setCallback(callback: ConnRefCallback): void;
  /**
   * How the connector is routed: `ConnType_PolyLine` (straight segments in
   * any direction) or `ConnType_Orthogonal` (horizontal and vertical segments
   * only).
   */
  routingType(): ConnTypeValue;
  /**
   * Sets how the connector is routed. If the router does not support the
   * type (see the RouterFlag values given to the Router constructor), it
   * uses a type it supports instead. Takes effect at the next
   * processTransaction().
   *
   * @throws TypeError or RangeError if `type` is not a ConnType value.
   */
  setRoutingType(type: ConnTypeValue): void;
  /**
   * Stores a flag that currently has no effect on routing(will be fixed in future
   * versions, now it is just a part of designed public API). To make routes
   * avoid crossings, set the `crossingPenalty` routing parameter.
   *
   * @remarks libavoid: `ConnRef::setHateCrossings` stores the flag, but the
   * router never reads it.
   */
  setHateCrossings(value: boolean): void;
  /** The flag set by setHateCrossings(). */
  doesHateCrossings(): boolean;
  /**
   * False if the router found no route and fell back to a straight line
   * between the ends, e.g. because obstacles block every path or pin
   * directions rule them out. A valid route may still cross obstacles: see
   * hasCrossingObstacles(). Meaningful after processTransaction().
   */
  hasValidRoute(): boolean;
  /**
   * True if the current route crosses at least one obstacle. It checks the
   * route as it was before orthogonal nudging and hyperedge improvement moved
   * parts of it, so it can disagree with displayRoute(). Meaningful after
   * processTransaction().
   */
  hasCrossingObstacles(): boolean;
  /**
   * Fixes the route to `route` (at least 2 points), e.g. one the user edited.
   * displayRoute() returns it at once, and processTransaction() neither
   * re-routes nor moves it, so the connector's callback is not called.
   * Obstacles are ignored. Other connectors still take the route into account,
   * e.g. when they are nudged apart from it or re-routed because of
   * `crossingPenalty`.
   *
   * Points on a straight line with their neighbours may be left out of
   * displayRoute(), including repeated points and points where the route
   * doubles back: (0,0), (100,0), (50,0) becomes (0,0), (50,0).
   *
   * Both ends become free points (ConnDirAll) at the first and last point,
   * detached from shapes and junctions at the next processTransaction(). This
   * replaces ends set in the current transaction, so a shape or junction they
   * used can be deleted in the same transaction. setSource() and setDest()
   * called later change the ends, but not the fixed route. Checkpoints and
   * routingType() changes have no effect on the route while it is fixed.
   *
   * May be called from a connector callback. hasValidRoute() keeps the result
   * of the last automatic routing; it is false if there was none.
   *
   * @throws TypeError if `route` is not an array of points with finite
   *   coordinates, RangeError if it has fewer than 2 points.
   * @remarks libavoid: `ConnRef::setFixedRoute`. A patch (`tools/patches/`)
   * keeps libavoid from changing fixed routes through orthogonal nudging,
   * crossing penalties and hyperedge improvement.
   */
  setFixedRoute(route: readonly PointLike[]): void;
  /**
   * Fixes the current route, as returned by displayRoute(). Unlike
   * setFixedRoute(), the ends stay attached to their shapes and junctions, but
   * the route does not follow when those move. After deleting one of them, the
   * fixed route stays, but set that end again with setSource() or setDest():
   * otherwise orthogonal routing can leave a straight line (hasValidRoute()
   * false) after clearFixedRoute(). May be called from a connector callback.
   *
   * @throws Error if the connector has no route of at least 2 points: call
   *   processTransaction() first. A connector whose two ends use the same pin
   *   or junction can have a 1-point route even then.
   * @remarks libavoid: `ConnRef::setFixedExistingRoute`, which asserts (and
   * aborts the module) without such a route.
   */
  setFixedExistingRoute(): void;
  /** True between setFixedRoute() or setFixedExistingRoute() and clearFixedRoute(). */
  hasFixedRoute(): boolean;
  /**
   * Routes the connector automatically again, between its current ends, at the
   * next processTransaction(). Until then displayRoute() still returns the
   * fixed route. May be called from a connector callback.
   */
  clearFixedRoute(): void;
}

/**
 * A point on a shape that connectors attach to. Created by `shape.addPin`
 * and removed with its shape.
 * To remove a single pin, call its delete(), which takes effect immediately.
 */
export interface ShapeConnectionPin extends Handle {
  /**
   * Sets the cost (≥ 0) of attaching a connector to this pin. Among pins of
   * the same class, cheaper pins are chosen first; without costs, the router
   * chooses only by the length of the resulting route.
   *
   * @throws TypeError if `cost` is not a finite number, RangeError if it is
   *   negative.
   */
  setConnectionCost(cost: number): void;
  /** Position on the parent shape's current polygon. */
  position(): Point;
  /** Directions connectors may leave the pin in. */
  directions(): ConnDirFlags;
  /**
   * Sets whether only one connector may attach to this pin; further
   * connectors to the same class then use other pins. By default, pins with
   * specific directions are exclusive and pins with ConnDirAll are not.
   */
  setExclusive(exclusive: boolean): void;
  /** Whether only one connector may attach to this pin; see setExclusive(). */
  isExclusive(): boolean;
  /**
   * Moves the pin. `position` is a new offset from the shape's top-left
   * corner, interpreted like `x`/`y` of `ShapeRef.addPin`: a fraction of the
   * size if the pin was created as `proportional`.
   */
  updatePosition(position: PointLike): void;
}

/** Created only through `shape.addPin` / `router.addConnector`; usable with instanceof. */
export type HandleConstructor<T> = (abstract new () => T) & { readonly prototype: T };

// ---------------------------------------------------------------------------
// Module

/** The initialised wasm module returned by AvoidLib.getInstance(). */
export interface Avoid {
  Router: RouterConstructor;
  Obstacle: ObstacleConstructor;
  ShapeRef: ObstacleConstructor<ShapeRef>;
  JunctionRef: ObstacleConstructor<JunctionRef>;
  ConnRef: HandleConstructor<ConnRef>;
  ShapeConnectionPin: HandleConstructor<ShapeConnectionPin>;
  Point: PointConstructor;
  Rect: RectConstructor;
  ConnDirFlag: ConnDirFlagEnum;
  ConnType: ConnTypeEnum;
  RouterFlag: RouterFlagEnum;
  RoutingOption: RoutingOptionEnum;
  RoutingParameter: RoutingParameterEnum;
  /**
   * Moves every edge of a polygon (≥ 3 points) outwards by `offset`, or
   * inwards for a negative `offset`. The points must be in clockwise order on
   * screen (y pointing down), like the corners of a rectangle listed
   * top-left, top-right, bottom-right, bottom-left; other orders give
   * meaningless results. Do not repeat the first point at the end.
   *
   * @throws RangeError if there are fewer than 3 points, two consecutive
   *   points are the same, or an edge doubles back along the previous one.
   * @remarks libavoid: `PolygonInterface::offsetPolygon`.
   */
  offsetPolygon(points: readonly PointLike[], offset: number): Point[];
  /**
   * The bounding rectangle of the points (≥ 1) as a 4-point polygon.
   *
   * @remarks libavoid: `PolygonInterface::boundingRectPolygon`.
   */
  boundingRectPolygon(points: readonly PointLike[]): Point[];
  /**
   * The bounding box of the points (≥ 1), grown by `offset` on every side.
   *
   * @remarks libavoid: `PolygonInterface::offsetBoundingBox`.
   */
  offsetBoundingBox(points: readonly PointLike[], offset: number): Rect;
  /**
   * undefined while the module works; the abort message once it aborted.
   *
   * A module aborts when the C++ code hits a fatal error, such as a failed
   * assertion. After that, every call into the module throws
   * `Error: program has already aborted!`, and its routers and handles are
   * lost. Create a new module with `AvoidLib.load()` or `createAvoidLib()`.
   *
   * Deleting does not throw that error after an abort, so that cleanup code
   * (`finally`, `using`) does not replace the error of the call that aborted:
   * `delete()` and `[Symbol.dispose]()` of every handle, and
   * `Router.deleteShape()`, `deleteJunction()` and `deleteConnector()`, only
   * mark the objects as deleted in JS and skip the checks that protect the
   * module. Deleting an object that is already deleted still throws.
   */
  readonly abortReason: string | undefined;
}

export interface CreateAvoidLibOptions {
  /** Same as the argument of AvoidLib.load(). */
  readonly wasm?: string | URL | WebAssembly.Module;
  /**
   * Called once with the abort message when this module aborts. An exception
   * it throws is reported with `console.error` and not rethrown. Not called if
   * loading fails; createAvoidLib() rejects instead.
   */
  readonly onAbort?: (reason: string) => void;
}

/**
 * Creates a new, independent module on every call. Unlike `AvoidLib`, nothing
 * is cached: each module has its own memory, so an abort of one module leaves
 * the others usable. Use it for a module with a different `wasm` than
 * `AvoidLib`, or to isolate routers from each other.
 *
 * @throws TypeError if `options` is not an object, `onAbort` is not a
 *   function, or `wasm` is not a valid argument of AvoidLib.load(). The
 *   returned promise rejects with it.
 * @throws Error if loading fails; the returned promise rejects with it.
 */
export declare function createAvoidLib(options?: CreateAvoidLibOptions): Promise<Avoid>;

export interface AvoidLibType {
  /**
   * The module once load() has completed, otherwise undefined. It goes back
   * to undefined when the module aborts.
   */
  avoidLib: Avoid | undefined;
  /**
   * Called once with the abort message when the module of AvoidLib aborts.
   * An exception it throws is reported with `console.error` and not rethrown.
   * Not called if load() fails; load() rejects instead.
   */
  onAbort: ((reason: string) => void) | undefined;
  /**
   * Loads and initialises the wasm module. Call once before getInstance().
   *
   * Calls made while the module is loading or after it has loaded resolve
   * with the same module, without loading again, if `wasm` is omitted or
   * equal to the `wasm` the current module was loaded with. Strings are compared by value, a
   * `URL` by its `href` (also against a string), a `WebAssembly.Module` by
   * identity.
   *
   * If loading fails, load() creates a new module with the `wasm` of this
   * call. After the module has aborted, load() creates a new module with
   * `wasm`, or, if `wasm` is omitted, with the `wasm` of the module that
   * aborted.
   *
   * @param wasm `libavoid.wasm` as a path or URL to fetch, or as an already
   *   compiled `WebAssembly.Module` to only instantiate. Omit it if the file is
   *   served next to the JS bundle or your bundler emits it. In every form
   *   (path, URL or module) it must be the
   *   `@cp949/libavoid-js/libavoid.wasm` of the same package version.
   * @throws TypeError if `wasm` is none of these.
   * @throws Error if AvoidLib is loading or has loaded with a different
   *   `wasm`. Use createAvoidLib() for a second module.
   */
  load(wasm?: string | URL | WebAssembly.Module): Promise<void>;
  /**
   * Returns the loaded module.
   *
   * @throws Error if load() has not completed, or if the module has aborted.
   *   After an abort the message contains the abort reason; call load()
   *   again to create a new module.
   */
  getInstance(): Avoid;
}

export declare const AvoidLib: AvoidLibType;
