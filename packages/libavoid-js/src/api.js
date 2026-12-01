// Public JS API, installed on the embind classes of embind/bindings.cpp.
//
// The bindings expose raw `_`-prefixed methods that take only numbers, handles
// and packed coordinates. This file adds the public methods on the same
// prototypes (no wrapper objects, so there is one JS object per handle):
//  - validates every argument before calling into wasm: the module is built
//    with ABORT_ON_WASM_EXCEPTIONS, and embind lets NaN and `undefined` enum
//    values through;
//  - dispatches on argument types (embind only overloads on argument count);
//  - converts geometry to and from Point / Rect / plain arrays;
//  - tracks ownership: the router owns shapes, junctions and connectors, and
//    shapes own their pins. `.delete()` / `Symbol.dispose` remove an
//    object through its owner, and using a removed object throws instead of
//    touching freed memory.
import { Point, Rect, coordsFromPoints, finite, pointsFromCoords, rectFromBox } from "./geometry.js";
import { createRouterStates } from "./router-state.js";

const CONN_DIR_ALL = 15;
// Highest id a caller may pass. libavoid assigns "highest id so far + 1" as an
// unsigned 32 bit number, so the range above stays free for assigned ids.
const MAX_ID = 0x7fffffff;
// Pin class ids: libavoid asserts > 0 and != CONNECTIONPIN_UNSET (INT_MAX).
// CONNECTIONPIN_CENTRE (INT_MAX - 1) is allowed: code generated from
// libavoid's debug output uses it (e.g. apps/example-browser/benchmark.js).
const MAX_PIN_CLASS_ID = 0x7fffffff - 1;

// Methods whose first parameter is a libavoid enum: [class, method, enum].
const ENUM_PARAMETERS = [
  ["Router", "setRoutingParameter", "RoutingParameter"],
  ["Router", "setRoutingOption", "RoutingOption"],
  ["Router", "routingParameter", "RoutingParameter"],
  ["Router", "routingOption", "RoutingOption"],
  ["ConnRef", "setRoutingType", "ConnType"],
];

/**
 * Installs the public API on an initialised module. Stub modules without the
 * bound classes (in tests) are left unchanged.
 */
export function installApi(avoid) {
  // module이 abort하면 common.js가 abort 메시지로 바꾼다.
  avoid.abortReason = undefined;
  if (!avoid.Router) return;
  avoid.Point = Point;
  avoid.Rect = Rect;
  installEnumArgumentChecks(avoid);
  installUnsupportedOptionCheck(avoid);
  const ownership = createOwnership();
  const states = createRouterStates();
  // abort한 module의 wasm 호출은 모두 "program has already aborted!"를 던진다.
  // 정리 코드(finally, using)의 delete가 그 오류로 원래 오류를 가리지 않게,
  // abort 뒤의 delete는 wasm을 부르지 않고 JS 쪽 ownership만 정리한다.
  const aborted = () => avoid.abortReason !== undefined;
  installRouter(avoid, ownership, states, aborted);
  installObstacles(avoid, ownership);
  installConnRef(avoid, ownership, states);
  installPin(avoid, ownership, aborted);
  installPolygonUtilities(avoid);
  for (const name of ["Obstacle", "ShapeRef", "JunctionRef", "ConnRef", "ShapeConnectionPin"]) {
    guardDeletedUse(avoid[name].prototype, name, ownership);
  }
}

// ---------------------------------------------------------------------------
// Ownership

function createOwnership() {
  const removed = new WeakSet();
  const children = new WeakMap(); // owner -> Set of owned handles
  const owners = new WeakMap(); // handle -> owner
  return {
    add(owner, child) {
      let set = children.get(owner);
      if (!set) children.set(owner, (set = new Set()));
      set.add(child);
      owners.set(child, owner);
      return child;
    },
    ownerOf(handle) {
      return owners.get(handle);
    },
    isRemoved(handle) {
      return removed.has(handle);
    },
    /** Marks `handle` and everything it owns as removed. */
    remove(handle) {
      removed.add(handle);
      const owned = children.get(handle);
      children.delete(handle);
      if (owned) for (const child of owned) this.remove(child);
      const owner = owners.get(handle);
      owners.delete(handle);
      children.get(owner)?.delete(handle);
    },
  };
}

/**
 * Wraps the public methods of `proto` so that calling them on a removed
 * handle throws (like embind does for deleted JS-owned objects).
 */
function guardDeletedUse(proto, className, ownership) {
  const skip = new Set(["constructor", "delete", "isDeleted", "isAliasOf", "clone", "deleteLater"]);
  for (const name of Object.getOwnPropertyNames(proto)) {
    if (skip.has(name) || name.startsWith("_")) continue;
    const fn = Object.getOwnPropertyDescriptor(proto, name).value;
    if (typeof fn !== "function") continue;
    proto[name] = function (...args) {
      if (ownership.isRemoved(this)) {
        throw new Error(`${this.constructor?.name || className}.${name}: the object was already deleted`);
      }
      return fn.apply(this, args);
    };
  }
}

/** Throws unless `value` is a live handle of class `Cls`. */
function requireHandle(value, Cls, ownership, name, context) {
  if (!(value instanceof Cls)) {
    throw new TypeError(`${context}: ${name} must be a ${Cls.name}, got ${describeValue(value)}`);
  }
  if (ownership.isRemoved(value) || value.isDeleted()) {
    throw new Error(`${context}: ${name} was already deleted`);
  }
  return value;
}

function requireOwnedBy(handle, owner, ownership, name, context) {
  if (ownership.ownerOf(handle) !== owner) {
    throw new Error(`${context}: ${name} belongs to a different Router`);
  }
}

function notCloneable(className) {
  return function () {
    throw new TypeError(`${className}.clone: not supported, the object is owned by its router`);
  };
}

// ---------------------------------------------------------------------------
// Argument helpers

function describeValue(value) {
  if (value === null) return "null";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return "an array";
  if (typeof value === "object") {
    const name = value.constructor?.name;
    return name && name !== "Object" ? `a ${name}` : "an object";
  }
  return typeof value;
}

function requireObject(value, name, context) {
  if (typeof value !== "object" || value === null) {
    throw new TypeError(`${context}: ${name} must be an object, got ${describeValue(value)}`);
  }
  return value;
}

function integerIn(value, min, max, name, context) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${context}: ${name} must be an integer from ${min} to ${max}, got ${describeValue(value)}`);
  }
  return value;
}

function optionalBoolean(value, fallback, name, context) {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") {
    throw new TypeError(`${context}: ${name} must be a boolean, got ${describeValue(value)}`);
  }
  return value;
}

function directionsOf(value, name, context) {
  return value === undefined ? CONN_DIR_ALL : integerIn(value, 0, CONN_DIR_ALL, name, context);
}

/** The `id` option: 0 (the default) lets libavoid assign a unique id. */
function idOption(options, context) {
  if (options === undefined) return 0;
  requireObject(options, "options", context);
  return options.id === undefined ? 0 : integerIn(options.id, 0, MAX_ID, "options.id", context);
}

function pointArgs(point, name, context) {
  requireObject(point, name, context);
  return [finite(point.x, `${name}.x`, context), finite(point.y, `${name}.y`, context)];
}

function rectArgs(rect, name, context) {
  requireObject(rect, name, context);
  return [
    finite(rect.x, `${name}.x`, context),
    finite(rect.y, `${name}.y`, context),
    finite(rect.width, `${name}.width`, context),
    finite(rect.height, `${name}.height`, context),
  ];
}

function polygonCoords(points, minPoints, context) {
  const coords = coordsFromPoints(points, context);
  if (points.length < minPoints) {
    throw new RangeError(
      `${context}: expected at least ${minPoints} point${minPoints === 1 ? "" : "s"}, got ${points.length}`,
    );
  }
  return coords;
}

// ---------------------------------------------------------------------------
// Enums

// Enums are plain numbers, which embind passes to C++ unchecked: `undefined`
// (e.g. a misspelt enum key) would silently become 0, and an out-of-range
// number would index past libavoid's parameter arrays.
function installEnumArgumentChecks(avoid) {
  for (const [className, methodName, enumName] of ENUM_PARAMETERS) {
    const proto = avoid[className].prototype;
    const original = proto[methodName];
    const validValues = new Set(Object.values(avoid[enumName]));
    proto[methodName] = function (value, ...rest) {
      if (typeof value !== "number") {
        throw new TypeError(
          `${className}.${methodName}: ${enumName} must be a number ` +
            `(e.g. Avoid.${enumName}.<name>), got ${value === null ? "null" : typeof value}`,
        );
      }
      if (!validValues.has(value)) {
        throw new RangeError(`${className}.${methodName}: invalid ${enumName} value ${value}`);
      }
      return original.call(this, value, ...rest);
    };
  }
  // The parameter value must be finite too (embind lets NaN through).
  const setRoutingParameter = avoid.Router.prototype.setRoutingParameter;
  avoid.Router.prototype.setRoutingParameter = function (parameter, value) {
    finite(value, "value", "Router.setRoutingParameter");
    return setRoutingParameter.call(this, parameter, value);
  };
  // embind는 bool 인자를 truthy 여부로 바꿔 "false"도 켬으로 받는다.
  const setRoutingOption = avoid.Router.prototype.setRoutingOption;
  avoid.Router.prototype.setRoutingOption = function (option, value) {
    if (typeof value !== "boolean") {
      throw new TypeError(`Router.setRoutingOption: value must be a boolean, got ${describeValue(value)}`);
    }
    return setRoutingOption.call(this, option, value);
  };
}

// 이 옵션을 켜면 libavoid가 라우팅 중에 junction과 connector를 추가, 삭제한다.
// JS의 ownership과 id 목록은 그 변경을 알지 못해 handle이 해제된 객체를 가리키고,
// 일부 도면에서는 abort한다.
function installUnsupportedOptionCheck(avoid) {
  const proto = avoid.Router.prototype;
  const setRoutingOption = proto.setRoutingOption;
  const unsupported = avoid.RoutingOption.improveHyperedgeRoutesMovingAddingAndDeletingJunctions;
  proto.setRoutingOption = function (option, value) {
    if (option === unsupported && value === true) {
      throw new Error(
        "Router.setRoutingOption: improveHyperedgeRoutesMovingAddingAndDeletingJunctions is not " +
          "supported, libavoid-js cannot track the objects it adds and deletes. " +
          "Use improveHyperedgeRoutesMovingJunctions.",
      );
    }
    return setRoutingOption.call(this, option, value);
  };
}

// ---------------------------------------------------------------------------
// Router

function installRouter(avoid, ownership, states, aborted) {
  const { Router, ShapeRef, JunctionRef, ConnRef } = avoid;
  const proto = Router.prototype;
  const raw = {
    delete: proto.delete,
    isDeleted: proto.isDeleted,
    processTransaction: proto.processTransaction,
    deleteShape: proto.deleteShape,
    deleteJunction: proto.deleteJunction,
    deleteConnector: proto.deleteConnector,
  };
  const owned = (router, handle, Cls, name, context) => {
    requireHandle(handle, Cls, ownership, name, context);
    requireOwnedBy(handle, router, ownership, name, context);
    return handle;
  };

  // libavoid asserts (and the module aborts) when a shape or junction is
  // deleted in the same transaction it was added in. Track those and throw.
  const markPending = (router, handle) => {
    states.of(router).pendingAdds.add(handle);
    return handle;
  };
  // libavoid는 대기 중인 삭제를 먼저 처리해 객체를 해제한 뒤 connector 끝 변경을
  // 적용한다. 변경이 그 객체를 가리키면 해제된 메모리를 읽는다.
  const requireNotPendingTarget = (router, handle, name, context) => {
    for (const ends of states.of(router).pendingEnds.values()) {
      if (ends.source === handle || ends.destination === handle) {
        throw new Error(
          `${context}: a connector end set in the current transaction uses this ${name}; ` +
            "call processTransaction() before deleting it",
        );
      }
    }
  };
  // libavoid는 이미 쓰는 id를 assert로 거부한다. 같은 transaction의 중복은
  // assert 없이 통과해 id가 겹친다.
  const newIdOption = (router, options, context) => {
    const id = idOption(options, context);
    if (id !== 0 && states.of(router).usedIds.has(id)) {
      throw new Error(
        `${context}: options.id ${id} is already used by another object of this router ` +
          "(a deleted shape or junction keeps its id until processTransaction())",
      );
    }
    return id;
  };
  const register = (router, handle) => {
    ownership.add(router, handle);
    states.of(router).usedIds.add(handle.id());
    return handle;
  };
  const deleteRawConnector = (router, state, { connector, id }) => {
    raw.deleteConnector.call(router, connector);
    state.usedIds.delete(id);
    // libavoid가 이 connector의 대기 중인 변경도 함께 버린다.
    state.pendingEnds.delete(connector);
  };
  // libavoid asserts that moving a shape keeps its number of points
  // (Obstacle::setNewPoly). The count is fixed at creation, so track it here.
  const pointCounts = new WeakMap(); // shape -> number of points
  const requirePointCount = (shape, count, context) => {
    const expected = pointCounts.get(shape);
    if (count !== expected) {
      throw new RangeError(
        `${context}: a shape keeps its number of points (libavoid); this shape has ${expected}, ` +
          `got ${count}. Delete it and add a new shape instead.`,
      );
    }
  };

  const requireNotPending = (router, handle, name, context) => {
    if (states.of(router).pendingAdds.has(handle)) {
      throw new Error(
        `${context}: the ${name} was added in the current transaction; ` +
          "call processTransaction() before deleting it",
      );
    }
  };

  Object.assign(proto, {
    processTransaction() {
      const state = states.of(this);
      // raw 호출 전에 비운다. 콜백에서 추가한 객체는 다음 transaction에 속한다.
      state.pendingAdds.clear();
      state.pendingEnds.clear();
      // 삭제 대기 중인 객체는 콜백이 실행되기 전에 해제된다.
      for (const id of state.retiringIds.splice(0)) state.usedIds.delete(id);
      const frame = { thrown: false, error: undefined };
      state.frames.push(frame);
      let changed;
      try {
        changed = raw.processTransaction.call(this);
      } finally {
        state.frames.pop();
      }
      if (state.frames.length === 0) flushDeferredDeletes(this, state);
      if (frame.thrown) throw frame.error;
      return changed;
    },

    addShape(shape, options) {
      const context = "Router.addShape";
      const id = newIdOption(this, options, context);
      const created = Array.isArray(shape)
        ? this._addShapePoly(polygonCoords(shape, 3, context), id)
        : this._addShapeRect(...rectArgs(shape, "shape", context), id);
      pointCounts.set(created, Array.isArray(shape) ? shape.length : 4);
      return markPending(this, register(this, created));
    },

    moveShape(shape, rectOrPointsOrDx, dy) {
      const context = "Router.moveShape";
      owned(this, shape, ShapeRef, "shape", context);
      if (typeof rectOrPointsOrDx === "number") {
        this._moveShapeDelta(shape, finite(rectOrPointsOrDx, "dx", context), finite(dy, "dy", context));
      } else if (Array.isArray(rectOrPointsOrDx)) {
        const coords = polygonCoords(rectOrPointsOrDx, 3, context);
        requirePointCount(shape, rectOrPointsOrDx.length, context);
        this._moveShapePoly(shape, coords);
      } else {
        const rect = rectArgs(rectOrPointsOrDx, "rect", context);
        requirePointCount(shape, 4, context);
        this._moveShapeRect(shape, ...rect);
      }
    },

    deleteShape(shape) {
      const context = "Router.deleteShape";
      owned(this, shape, ShapeRef, "shape", context);
      if (aborted()) {
        ownership.remove(shape);
        return;
      }
      requireNotPending(this, shape, "shape", context);
      requireNotPendingTarget(this, shape, "shape", context);
      states.of(this).retiringIds.push(shape.id());
      raw.deleteShape.call(this, shape);
      ownership.remove(shape);
    },

    addJunction(position, options) {
      const context = "Router.addJunction";
      const id = newIdOption(this, options, context);
      return markPending(this, register(this, this._addJunction(...pointArgs(position, "position", context), id)));
    },

    moveJunction(junction, pointOrDx, dy) {
      const context = "Router.moveJunction";
      owned(this, junction, JunctionRef, "junction", context);
      if (typeof pointOrDx === "number") {
        this._moveJunctionBy(junction, finite(pointOrDx, "dx", context), finite(dy, "dy", context));
      } else {
        this._moveJunctionTo(junction, ...pointArgs(pointOrDx, "position", context));
      }
    },

    deleteJunction(junction) {
      const context = "Router.deleteJunction";
      owned(this, junction, JunctionRef, "junction", context);
      if (aborted()) {
        ownership.remove(junction);
        return;
      }
      requireNotPending(this, junction, "junction", context);
      requireNotPendingTarget(this, junction, "junction", context);
      states.of(this).retiringIds.push(junction.id());
      raw.deleteJunction.call(this, junction);
      ownership.remove(junction);
    },

    addConnector(source, destination, options) {
      const context = "Router.addConnector";
      // Validate everything before creating anything.
      const src = connEndOf(avoid, ownership, this, source, "source", context);
      const dst = connEndOf(avoid, ownership, this, destination, "destination", context);
      const id = newIdOption(this, options, context);
      const conn = register(this, this._addConnector(id));
      const state = states.of(this);
      applyConnEnd(state, conn, src, true);
      applyConnEnd(state, conn, dst, false);
      return conn;
    },

    deleteConnector(connector) {
      owned(this, connector, ConnRef, "connector", "Router.deleteConnector");
      if (aborted()) {
        ownership.remove(connector);
        return;
      }
      const state = states.of(this);
      // libavoid는 라우팅 뒤에 connector 목록을 순회하며 콜백을 부른다. 그 사이에
      // 해제하면 해제된 connector에 접근하므로, 처리가 끝난 뒤에 해제한다.
      const deletion = { connector, id: connector.id() };
      if (state.frames.length > 0) {
        state.deferredDeletes.push(deletion);
      } else {
        deleteRawConnector(this, state, deletion);
      }
      ownership.remove(connector);
    },
  });

  function flushDeferredDeletes(router, state) {
    for (const deletion of state.deferredDeletes.splice(0)) {
      deleteRawConnector(router, state, deletion);
    }
  }

  // Deleting the router frees everything it owns, so mark all of it removed.
  function deleteRouter() {
    if (aborted()) {
      // raw delete를 부르지 않아 embind handle은 지워지지 않는다. 삭제 여부는 ownership이 기억한다.
      if (ownership.isRemoved(this)) throw new Error("Router.delete: the object was already deleted");
      ownership.remove(this);
      states.drop(this);
      return;
    }
    if (!this.isDeleted()) {
      if (states.of(this).frames.length > 0) {
        throw new Error(
          "Router.delete: cannot delete the router while processTransaction() is running, " +
            "e.g. from a connector callback",
        );
      }
      ownership.remove(this);
      states.drop(this);
    }
    raw.delete.call(this);
  }
  proto.delete = deleteRouter;
  proto[Symbol.dispose] = deleteRouter;
  proto.isDeleted = function () {
    return ownership.isRemoved(this) || raw.isDeleted.call(this);
  };
  installSegmentPenaltyCheck(avoid, states);
  installRouterFlagCheck(avoid, states);
}

// libavoid는 정렬 경로를 찾을 때 segmentPenalty가 0보다 크다고 assert한다(makepath.cpp).
// 정렬 라우팅을 쓰는 router만 0을 거부한다. 음수는 libavoid가 기본값으로 바꾼다.
function installSegmentPenaltyCheck(avoid, states) {
  const proto = avoid.Router.prototype;
  const setRoutingParameter = proto.setRoutingParameter;
  const { segmentPenalty } = avoid.RoutingParameter;
  proto.setRoutingParameter = function (parameter, value) {
    if (parameter === segmentPenalty && value === 0 && states.of(this).orthogonal) {
      throw new RangeError(
        "Router.setRoutingParameter: segmentPenalty must not be 0 on a router with OrthogonalRouting " +
          "(libavoid needs a bend penalty to route orthogonally); use a small positive value instead",
      );
    }
    return setRoutingParameter.call(this, parameter, value);
  };
}

// RouterFlag의 어느 비트도 없으면 libavoid가 assert하고, 그 밖의 비트는 무시한다.
// Proxy라서 prototype, instanceof, name은 embind 생성자 그대로다.
// 정렬 라우팅을 쓰는지는 router 상태에 남긴다. libavoid가 flags를 돌려주지 않는다.
function installRouterFlagCheck(avoid, states) {
  const allFlags = Object.values(avoid.RouterFlag).reduce((all, flag) => all | flag, 0);
  const { OrthogonalRouting } = avoid.RouterFlag;
  const CheckedRouter = new Proxy(avoid.Router, {
    construct(target, args, newTarget) {
      const flags = integerIn(args[0], 1, allFlags, "flags", "Router");
      const router = Reflect.construct(target, args, newTarget);
      states.of(router).orthogonal = (flags & OrthogonalRouting) !== 0;
      return router;
    },
  });
  avoid.Router = CheckedRouter;
}

/**
 * Validates a ConnEndLike and returns the obstacle it attaches to (`target`,
 * null for a free point) and a function that applies it to a connector:
 * `apply(conn, isSource)`.
 */
function connEndOf(avoid, ownership, router, end, name, context) {
  const { ShapeRef, JunctionRef } = avoid;
  if (end instanceof ShapeRef) {
    throw new TypeError(`${context}: ${name} must be {shape, pin}, not a ShapeRef (pass the pin class id as well)`);
  }
  if (end instanceof JunctionRef) {
    throw new TypeError(`${context}: ${name} must be {junction}, not a JunctionRef`);
  }
  requireObject(end, name, context);
  if ("shape" in end) {
    const shape = requireHandle(end.shape, ShapeRef, ownership, `${name}.shape`, context);
    requireOwnedBy(shape, router, ownership, `${name}.shape`, context);
    const pin = integerIn(end.pin, 1, MAX_PIN_CLASS_ID, `${name}.pin`, context);
    return { target: shape, apply: (conn, isSource) => conn._setEndPin(isSource, shape, pin) };
  }
  if ("junction" in end) {
    const junction = requireHandle(end.junction, JunctionRef, ownership, `${name}.junction`, context);
    requireOwnedBy(junction, router, ownership, `${name}.junction`, context);
    return { target: junction, apply: (conn, isSource) => conn._setEndJunction(isSource, junction) };
  }
  if ("x" in end || "y" in end) {
    const [x, y] = pointArgs(end, name, context);
    const directions = directionsOf(end.directions, `${name}.directions`, context);
    return { target: null, apply: (conn, isSource) => conn._setEndPoint(isSource, x, y, directions) };
  }
  throw new TypeError(`${context}: ${name} must be {x, y}, {shape, pin} or {junction}`);
}

/** `connEndOf`의 결과를 적용하고, 처리 전까지 연결 대상을 기록한다. */
function applyConnEnd(state, conn, end, isSource) {
  end.apply(conn, isSource);
  let ends = state.pendingEnds.get(conn);
  if (!ends) state.pendingEnds.set(conn, (ends = { source: null, destination: null }));
  ends[isSource ? "source" : "destination"] = end.target;
}

// ---------------------------------------------------------------------------
// Obstacles: ShapeRef and JunctionRef

function installObstacles(avoid, ownership) {
  const { Obstacle, ShapeRef, JunctionRef } = avoid;

  Object.assign(Obstacle.prototype, {
    polygon() {
      return pointsFromCoords(this._polygon());
    },
    position() {
      const { x, y } = this._position();
      return new Point(x, y);
    },
    routingBox() {
      return rectFromBox(this._routingBox());
    },
  });

  Object.assign(ShapeRef.prototype, {
    addPin(pin) {
      const context = "ShapeRef.addPin";
      requireObject(pin, "pin", context);
      return ownership.add(
        this,
        this._addPin(
          integerIn(pin.classId, 1, MAX_PIN_CLASS_ID, "pin.classId", context),
          finite(pin.x, "pin.x", context),
          finite(pin.y, "pin.y", context),
          optionalBoolean(pin.proportional, true, "pin.proportional", context),
          pin.insideOffset === undefined ? 0 : finite(pin.insideOffset, "pin.insideOffset", context),
          directionsOf(pin.directions, "pin.directions", context),
        ),
      );
    },
  });

  Object.assign(JunctionRef.prototype, {
    recommendedPosition() {
      const { x, y } = this._recommendedPosition();
      return new Point(x, y);
    },
  });

  installRouterOwnedDelete(ShapeRef, "deleteShape", ownership);
  installRouterOwnedDelete(JunctionRef, "deleteJunction", ownership);
}

/** `.delete()` / `Symbol.dispose` remove the object through its router. */
function installRouterOwnedDelete(Cls, routerMethod, ownership) {
  const className = Cls.name;
  function remove() {
    if (ownership.isRemoved(this)) {
      throw new Error(`${className}.delete: the object was already deleted`);
    }
    ownership.ownerOf(this)[routerMethod](this);
  }
  Object.assign(Cls.prototype, {
    delete: remove,
    [Symbol.dispose]: remove,
    isDeleted() {
      return ownership.isRemoved(this);
    },
    clone: notCloneable(className),
  });
}

// ---------------------------------------------------------------------------
// Connectors

function installConnRef(avoid, ownership, states) {
  const { ConnRef } = avoid;
  const context = (method) => `ConnRef.${method}`;

  Object.assign(ConnRef.prototype, {
    setSource(end) {
      const router = ownership.ownerOf(this);
      const source = connEndOf(avoid, ownership, router, end, "source", context("setSource"));
      applyConnEnd(states.of(router), this, source, true);
    },
    setDest(end) {
      const router = ownership.ownerOf(this);
      const destination = connEndOf(avoid, ownership, router, end, "destination", context("setDest"));
      applyConnEnd(states.of(router), this, destination, false);
    },
    displayRoute() {
      return pointsFromCoords(this._displayRoute());
    },
    setRoutingCheckpoints(checkpoints) {
      const ctx = context("setRoutingCheckpoints");
      if (!Array.isArray(checkpoints)) {
        throw new TypeError(`${ctx}: expected an array of checkpoints, got ${describeValue(checkpoints)}`);
      }
      const packed = new Array(checkpoints.length * 4);
      checkpoints.forEach((cp, i) => {
        const name = `checkpoint ${i}`;
        [packed[4 * i], packed[4 * i + 1]] = pointArgs(cp, name, ctx);
        packed[4 * i + 2] = directionsOf(cp.arrival, `${name}.arrival`, ctx);
        packed[4 * i + 3] = directionsOf(cp.departure, `${name}.departure`, ctx);
      });
      this._setCheckpoints(packed);
    },
    routingCheckpoints() {
      const packed = this._checkpoints();
      const checkpoints = new Array(packed.length / 4);
      for (let i = 0; i < checkpoints.length; i++) {
        checkpoints[i] = {
          x: packed[4 * i],
          y: packed[4 * i + 1],
          arrival: packed[4 * i + 2],
          departure: packed[4 * i + 3],
        };
      }
      return checkpoints;
    },
    setFixedRoute(route) {
      const ctx = context("setFixedRoute");
      this._setFixedRoute(polygonCoords(route, 2, ctx));
      // libavoid가 두 끝을 경로 양 끝의 점으로 바꾸고, 대기 중인 끝 변경을 덮어쓴다
      // (actioninfo.cpp의 addConnEndUpdate). 그래서 이 connector가 가리키는 대상은 없다.
      states.of(ownership.ownerOf(this)).pendingEnds.set(this, { source: null, destination: null });
    },
    // libavoid는 2점 미만의 경로를 assert로 거부한다. 처리 전의 connector는 경로가 없고,
    // 두 끝이 같은 pin이나 junction을 쓰면 처리 뒤에도 경로가 1점일 수 있다.
    setFixedExistingRoute() {
      if (this._routeSize() < 2) {
        throw new Error(
          `${context("setFixedExistingRoute")}: the connector has no route of at least 2 points; ` +
            "call processTransaction() first (ends that share a pin or junction can leave a 1-point route)",
        );
      }
      this._setFixedExistingRoute();
    },
    setCallback(callback) {
      if (typeof callback !== "function") {
        throw new TypeError(`${context("setCallback")}: callback must be a function, got ${describeValue(callback)}`);
      }
      const router = ownership.ownerOf(this);
      // C++ calls back without arguments; pass this handle, so the callback
      // gets the same object the user holds (no new handle per call).
      this._setCallback(() => {
        // 앞선 콜백이 삭제한 connector는 알리지 않는다.
        if (ownership.isRemoved(this)) return;
        // 예외가 wasm을 지나가면 module이 abort된다. 보관했다가
        // processTransaction()이 반환한 뒤 다시 던진다.
        try {
          callback(this);
        } catch (error) {
          keepCallbackError(states.of(router), error);
        }
      });
    },
  });

  installRouterOwnedDelete(ConnRef, "deleteConnector", ownership);
}

/** 가장 안쪽 processTransaction()의 첫 예외를 보관하고, 나머지는 기록만 한다. */
function keepCallbackError(state, error) {
  const frame = state.frames[state.frames.length - 1];
  if (!frame.thrown) {
    frame.thrown = true;
    frame.error = error;
  } else {
    console.error("ConnRef callback: another callback already threw in this processTransaction():", error);
  }
}

// ---------------------------------------------------------------------------
// Connection pins

function installPin(avoid, ownership, aborted) {
  const { ShapeConnectionPin } = avoid;
  const proto = ShapeConnectionPin.prototype;
  const rawDelete = proto.delete;
  const rawIsDeleted = proto.isDeleted;
  const rawSetConnectionCost = proto.setConnectionCost;

  // The pin's destructor detaches it from its parent and from connector ends,
  // so deleting it directly is correct (and immediate, not transactional).
  function deletePin() {
    if (ownership.isRemoved(this)) {
      throw new Error("ShapeConnectionPin.delete: the object was already deleted");
    }
    if (!aborted()) rawDelete.call(this);
    ownership.remove(this);
  }

  Object.assign(proto, {
    position() {
      const { x, y } = this._position();
      return new Point(x, y);
    },
    // libavoid asserts (and the module aborts) on a negative cost.
    setConnectionCost(cost) {
      const context = "ShapeConnectionPin.setConnectionCost";
      if (finite(cost, "cost", context) < 0) {
        throw new RangeError(`${context}: cost must be >= 0, got ${cost}`);
      }
      rawSetConnectionCost.call(this, cost);
    },
    updatePosition(position) {
      this._updatePosition(...pointArgs(position, "position", "ShapeConnectionPin.updatePosition"));
    },
    delete: deletePin,
    [Symbol.dispose]: deletePin,
    isDeleted() {
      return ownership.isRemoved(this) || rawIsDeleted.call(this);
    },
    clone: notCloneable("ShapeConnectionPin"),
  });
}

// ---------------------------------------------------------------------------
// Polygon utilities (libavoid's PolygonInterface methods as free functions)

function installPolygonUtilities(avoid) {
  const raw = {
    offsetPolygon: avoid._offsetPolygon,
    boundingRectPolygon: avoid._boundingRectPolygon,
    offsetBoundingBox: avoid._offsetBoundingBox,
  };
  avoid.offsetPolygon = (points, offset) => {
    const context = "offsetPolygon";
    const coords = polygonCoords(points, 3, context);
    // 길이가 0인 변은 libavoid가 법선을 (0, 0)으로 두어, 유한하지만 틀린 좌표가 나온다.
    points.forEach((point, i) => {
      const next = (i + 1) % points.length;
      if (point.x === points[next].x && point.y === points[next].y) {
        throw new RangeError(
          `${context}: points ${i} and ${next} are the same, the edge between them has no direction`,
        );
      }
    });
    const result = raw.offsetPolygon(coords, finite(offset, "offset", context));
    // 직전 변을 따라 되돌아가는 변에서는 libavoid가 0으로 나눈다.
    if (!result.every(Number.isFinite)) {
      throw new RangeError(`${context}: cannot offset this polygon, an edge doubles back along the previous one`);
    }
    return pointsFromCoords(result);
  };
  avoid.boundingRectPolygon = (points) => {
    return pointsFromCoords(raw.boundingRectPolygon(polygonCoords(points, 1, "boundingRectPolygon")));
  };
  avoid.offsetBoundingBox = (points, offset) => {
    const context = "offsetBoundingBox";
    const coords = polygonCoords(points, 1, context);
    return rectFromBox(raw.offsetBoundingBox(coords, finite(offset, "offset", context)));
  };
}
