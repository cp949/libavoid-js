// seed로 재현하는 공개 API 무작위 연산 생성기.
//
// test/node-only/random-operations.test.mjs와 tools/leakcheck/scenarios.mjs가
// 함께 쓴다. 그래서 vitest를 import하지 않고, 실패는 Error를 던져 알린다.
//
// 생성기는 api.js의 거부 규칙을 따로 모형화한다.
//  - 살아 있는 handle과 삭제한 handle.
//  - 이번 transaction에서 추가한 shape, junction.
//  - 이번 transaction에서 바꾼 connector 끝과 그 연결 대상.
//  - 사용 중인 id와 다음 processTransaction()까지 묶인 id.
//  - connector마다 경로가 있는지, 고정 경로면 그때의 displayRoute().
//  - 바꾼 routing 설정.
// 이 모형으로 허용 연산과 거부 연산을 나눈다. 허용 연산이 던지거나 거부 연산이
// 다른 오류 타입을 던지면 실패다.
//
// 연산 기록은 한 줄에 하나다. 변수 이름(s1, j1, c1, p1)으로 handle을 가리켜
// 기록만 보고 재현 코드를 쓸 수 있게 한다.

/** 32비트 seed의 PRNG. 같은 seed는 같은 수열을 낸다. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 좌표 범위. 좁게 잡아 shape끼리 겹치고 끝점이 shape 안에 놓이는 장면이 자주 나온다.
const WORLD = 400;
// 실패 메시지에 남기는 최근 연산 수.
const RECENT_OPS = 25;

/**
 * seed로 정한 공개 API 연산을 `steps`번 실행한다. 실패하면 seed, 단계, 최근 연산을 담아 던진다.
 * 던지는 Error의 `ops`에 전체 기록이 있다.
 * @param {object} Avoid createAvoidLib()가 만든 module
 * @param {{ seed: number, steps: number }} options
 * @returns {{ ops: string[] }} 실행한 연산의 한 줄 기록
 */
export function runRandomOperations(Avoid, { seed, steps }) {
  const rng = mulberry32(seed);
  const ops = [];
  let step = 0;
  try {
    const run = new RandomRun(Avoid, rng, ops);
    for (step = 1; step <= steps; step++) run.step();
    step = "end";
    run.finish();
  } catch (error) {
    const abort = Avoid.abortReason === undefined ? "" : `\nabortReason: ${Avoid.abortReason}`;
    const failure = new Error(
      `random operations failed: seed ${seed}, step ${step}: ${error?.message ?? error}${abort}\n` +
        `recent operations:\n  ${ops.slice(-RECENT_OPS).join("\n  ")}`,
      { cause: error },
    );
    // 최소 재현을 만들 때 쓰는 전체 기록.
    failure.ops = ops;
    throw failure;
  }
  return { ops };
}

class RandomRun {
  constructor(Avoid, rng, ops) {
    this.Avoid = Avoid;
    this.rng = rng;
    this.ops = ops;
    this.counters = { s: 0, j: 0, c: 0, p: 0 };
    this.shapes = []; // { name, handle, pointCount, pins: [{ name, handle, classId }] }
    this.junctions = []; // { name, handle }
    // routed: processTransaction()이나 setFixedRoute()로 경로가 생겼는지.
    // fixed: 고정 경로면 고정할 때의 displayRoute() 문자열, 아니면 null.
    this.conns = []; // { name, handle, routed, fixed }
    this.deleted = []; // { name, handle }: 삭제한 모든 handle
    this.pendingAdds = new Set(); // 이번 transaction에서 추가한 shape, junction handle
    this.pendingEnds = new Map(); // connector handle -> { source, destination } 연결 대상
    this.usedIds = new Set(); // 살아 있는 객체와 처리 전 삭제한 shape, junction의 id
    this.retiringIds = []; // 다음 processTransaction()에 풀리는 id
    this.markers = []; // 이번 processTransaction()에서 callback이 던진 표식 오류

    this.flags = this.pick([1, 2, 3]);
    this.router = new Avoid.Router(this.flags);
    this.log(`router = new Avoid.Router(${this.flags})`);
    this.operations = this.buildOperations();
  }

  // -------------------------------------------------------------------------
  // 난수와 기록

  int(min, max) {
    return min + Math.floor(this.rng() * (max - min + 1));
  }
  chance(p) {
    return this.rng() < p;
  }
  pick(items) {
    return items[Math.floor(this.rng() * items.length)];
  }
  log(line) {
    this.ops.push(line);
  }
  name(kind) {
    this.counters[kind] += 1;
    return `${kind}${this.counters[kind]}`;
  }

  // -------------------------------------------------------------------------
  // 연산 선택

  step() {
    const candidates = this.operations.filter((op) => !op.when || op.when());
    const total = candidates.reduce((sum, op) => sum + op.weight, 0);
    let r = this.rng() * total;
    for (const op of candidates) {
      r -= op.weight;
      if (r < 0) return op.run();
    }
    return candidates.at(-1).run();
  }

  // 가중치:
  //  - processTransaction은 6~7 연산마다 한 번 온다. 한 transaction에 추가, 이동, 끝 변경이
  //    섞이고, 처리 사이에 장면이 바뀐다.
  //  - 추가가 삭제보다 잦다. 장면이 shape, connector 수십 개 규모로 자란다.
  //  - 거부 연산은 합쳐서 5% 안팎이다. 거부 뒤에도 router를 계속 쓰는지 보되, 정상 연산의
  //    조합을 밀어내지 않는다.
  buildOperations() {
    const hasShapes = () => this.shapes.length > 0;
    const hasPins = () => this.allPins().length > 0;
    const hasJunctions = () => this.junctions.length > 0;
    const hasConns = () => this.conns.length > 0;
    return [
      // router
      { weight: 14, run: () => this.processTransaction() },
      { weight: 2, run: () => this.setRoutingParameter() },
      { weight: 2, run: () => this.setRoutingOption() },
      // shape
      { weight: 6, run: () => this.addRectShape() },
      { weight: 3, run: () => this.addPolygonShape() },
      { weight: 6, when: hasShapes, run: () => this.moveShape() },
      { weight: 3, when: () => this.deletableObstacles(this.shapes).length > 0, run: () => this.deleteShape() },
      { weight: 5, when: hasShapes, run: () => this.addPin() },
      { weight: 2, when: hasPins, run: () => this.deletePin() },
      { weight: 1, when: hasPins, run: () => this.setConnectionCost() },
      { weight: 1, when: hasPins, run: () => this.setExclusive() },
      { weight: 1, when: hasPins, run: () => this.updatePinPosition() },
      // junction
      { weight: 3, run: () => this.addJunction() },
      { weight: 3, when: hasJunctions, run: () => this.moveJunction() },
      {
        weight: 2,
        when: () => this.deletableObstacles(this.junctions).length > 0,
        run: () => this.deleteJunction(),
      },
      { weight: 1, when: hasJunctions, run: () => this.setPositionFixed() },
      // connector
      { weight: 7, run: () => this.addConnector() },
      { weight: 2, when: hasConns, run: () => this.setEnd(true) },
      { weight: 2, when: hasConns, run: () => this.setEnd(false) },
      { weight: 2, when: hasConns, run: () => this.deleteConnector() },
      { weight: 2, when: hasConns, run: () => this.setRoutingCheckpoints() },
      { weight: 1, when: hasConns, run: () => this.setRoutingType() },
      { weight: 3, when: hasConns, run: () => this.setCallback() },
      // 고정 경로
      { weight: 2, when: hasConns, run: () => this.setFixedRoute() },
      { weight: 2, when: hasConns, run: () => this.setFixedExistingRoute() },
      { weight: 1.5, when: () => this.conns.some((c) => c.fixed !== null), run: () => this.clearFixedRoute() },
      // 설정 읽기
      { weight: 1, run: () => this.readSettings() },
      // 거부 연산
      { weight: 0.7, when: hasConns, run: () => this.rejectBadRoute() },
      { weight: 0.7, when: () => this.pendingAddsLive().length > 0, run: () => this.rejectDeletePendingAdd() },
      { weight: 0.7, when: () => this.pendingTargetsOnly().length > 0, run: () => this.rejectDeletePendingTarget() },
      { weight: 0.7, when: hasShapes, run: () => this.rejectMoveWrongPointCount() },
      { weight: 0.7, when: () => [...this.usedIds].some((id) => id <= 0x7fffffff), run: () => this.rejectUsedId() },
      { weight: 0.7, run: () => this.rejectNaN() },
      { weight: 0.7, run: () => this.rejectBadEnum() },
      { weight: 0.7, when: () => this.deleted.length > 0, run: () => this.rejectDeletedHandle() },
    ];
  }

  // -------------------------------------------------------------------------
  // 상태 조회

  allPins() {
    return this.shapes.flatMap((shape) => shape.pins);
  }
  allHandles() {
    return [...this.shapes, ...this.junctions, ...this.conns, ...this.allPins(), ...this.deleted];
  }
  isPendingTarget(handle) {
    for (const ends of this.pendingEnds.values()) {
      if (ends.source === handle || ends.destination === handle) return true;
    }
    return false;
  }
  // 지금 삭제해도 되는 shape나 junction. 같은 transaction에서 추가했거나, 끝 변경이 가리키면 안 된다.
  deletableObstacles(list) {
    return list.filter((o) => !this.pendingAdds.has(o.handle) && !this.isPendingTarget(o.handle));
  }
  pendingAddsLive() {
    return [...this.shapes, ...this.junctions].filter((o) => this.pendingAdds.has(o.handle));
  }
  pendingTargetsOnly() {
    return [...this.shapes, ...this.junctions].filter(
      (o) => !this.pendingAdds.has(o.handle) && this.isPendingTarget(o.handle),
    );
  }

  // -------------------------------------------------------------------------
  // 값 생성

  point() {
    return { x: this.int(0, WORLD), y: this.int(0, WORLD) };
  }
  // 가끔 폭이나 높이가 0인 선 모양 사각형을 만든다.
  rect() {
    const size = () => (this.chance(0.05) ? 0 : this.int(4, 60));
    return { x: this.int(0, WORLD), y: this.int(0, WORLD), width: size(), height: size() };
  }
  // 볼록 다각형을 화면 기준 시계 방향(y 아래쪽)으로 만든다. 사각형(Rect)의 꼭짓점 순서와 같다.
  // libavoid의 전제 조건이라 이 밖의 다각형은 만들지 않는다.
  //  - 점이 shape 안에 있는지는 inPoly()가 정한다. 이 함수는 볼록 다각형에서만 맞다
  //    (Aksem/adaptagrams 저장소 cola/libavoid/geometry.cpp의 inPoly 주석).
  //  - inPoly()는 모든 변에서 vecDir()가 -1이 아니면 안쪽으로 본다. 화면 기준 시계 방향
  //    순서에서만 안쪽이 그 쪽이다. router.cpp의 shapeContainingPoint()와
  //    generateContains()가 routing polygon에 이 판정을 쓴다.
  polygon(count) {
    const center = this.point();
    const radius = this.int(10, 40);
    const offset = this.rng() * 2 * Math.PI;
    const points = [];
    for (let i = 0; i < count; i++) {
      const angle = offset + ((i + this.rng() * 0.5) / count) * 2 * Math.PI;
      points.push({
        x: Math.round(center.x + radius * Math.cos(angle)),
        y: Math.round(center.y + radius * Math.sin(angle)),
      });
    }
    return points;
  }
  directions() {
    return this.pick([undefined, undefined, 15, 1, 2, 4, 8, 3, 12, this.int(0, 15)]);
  }
  explicitId() {
    // 0이면 libavoid가 정한다. 가끔 쓰지 않는 id를 직접 준다.
    if (!this.chance(0.2)) return undefined;
    for (;;) {
      const id = this.chance(0.05) ? 0x7fffffff - this.int(0, 3) : this.int(1, 5000);
      if (!this.usedIds.has(id)) return id;
    }
  }
  addOptions() {
    const id = this.explicitId();
    return id === undefined ? undefined : { id };
  }
  json(value) {
    return JSON.stringify(value);
  }

  // connector 끝. 연결 대상 handle(없으면 null)과 기록 문자열을 함께 돌려준다.
  // pin class는 1~3에서 고른다. shape에 그 class의 pin이 없을 수도 있다.
  end() {
    const kind = this.pick(["point", "point", "shape", "shape", "shape", "junction"]);
    if (kind === "shape" && this.shapes.length > 0) {
      const shape = this.pick(this.shapes);
      const pin = shape.pins.length > 0 && this.chance(0.8) ? this.pick(shape.pins).classId : this.int(1, 3);
      return {
        value: { shape: shape.handle, pin },
        target: shape.handle,
        text: `{ shape: ${shape.name}, pin: ${pin} }`,
      };
    }
    if (kind === "junction" && this.junctions.length > 0) {
      const junction = this.pick(this.junctions);
      return { value: { junction: junction.handle }, target: junction.handle, text: `{ junction: ${junction.name} }` };
    }
    const value = this.point();
    const directions = this.directions();
    if (directions !== undefined) value.directions = directions;
    return { value, target: null, text: this.json(value) };
  }

  // -------------------------------------------------------------------------
  // router

  processTransaction() {
    this.log("router.processTransaction()");
    this.pendingAdds.clear();
    this.pendingEnds.clear();
    for (const id of this.retiringIds.splice(0)) this.usedIds.delete(id);
    this.markers = [];
    // 지금 있는 connector는 모두 이번 처리에서 경로를 얻는다. callback이 읽기 전에 표시한다.
    for (const conn of this.conns) conn.routed = true;
    let thrown;
    try {
      this.router.processTransaction();
    } catch (error) {
      thrown = error;
    }
    this.checkInvariants(thrown);
  }

  // 매 processTransaction() 뒤의 불변식.
  checkInvariants(thrown) {
    const { Avoid } = this;
    if (Avoid.abortReason !== undefined) {
      throw new Error(`invariant: module aborted: ${Avoid.abortReason}`, { cause: thrown });
    }
    if (this.markers.length > 0) {
      if (thrown !== this.markers[0]) {
        throw new Error(
          `invariant: processTransaction() must rethrow the first callback marker (${this.markers[0].message}), ` +
            `got ${thrown === undefined ? "no error" : thrown}`,
          { cause: thrown },
        );
      }
    } else if (thrown !== undefined) {
      throw thrown;
    }
    for (const conn of this.conns) {
      const route = conn.handle.displayRoute();
      if (!route.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))) {
        throw new Error(`invariant: ${conn.name}.displayRoute() has a non-finite coordinate: ${this.json(route)}`);
      }
      this.checkFixed(conn, route);
    }
    for (const item of this.deleted) {
      if (!item.handle.isDeleted()) throw new Error(`invariant: deleted ${item.name}.isDeleted() is false`);
    }
  }

  // 고정 경로는 clearFixedRoute()나 다음 setFixedRoute() 전까지 바뀌지 않는다.
  checkFixed(conn, route = conn.handle.displayRoute()) {
    const fixed = conn.handle.hasFixedRoute();
    if (fixed !== (conn.fixed !== null)) {
      throw new Error(`invariant: ${conn.name}.hasFixedRoute() is ${fixed}`);
    }
    if (fixed && this.json(route) !== conn.fixed) {
      throw new Error(`invariant: fixed route of ${conn.name} changed from ${conn.fixed} to ${this.json(route)}`);
    }
  }

  setRoutingParameter() {
    const { RoutingParameter } = this.Avoid;
    const name = this.pick(Object.keys(RoutingParameter));
    const value = this.pick([-1, 0, this.int(1, 10), this.int(10, 500)]);
    const text = `router.setRoutingParameter(RoutingParameter.${name}, ${value})`;
    // 정렬 라우팅을 쓰는 router는 segmentPenalty 0을 거부한다(libavoid가 assert한다).
    if (name === "segmentPenalty" && value === 0 && this.flags & this.Avoid.RouterFlag.OrthogonalRouting) {
      const before = this.router.routingParameter(RoutingParameter[name]);
      this.expectRejected(text, RangeError, () => this.router.setRoutingParameter(RoutingParameter[name], value));
      this.checkParameter(name, before);
      return;
    }
    this.log(text);
    this.router.setRoutingParameter(RoutingParameter[name], value);
    // 음수는 libavoid가 0 이상의 기본값으로 바꾼다.
    if (value >= 0) this.checkParameter(name, value);
    else if (!(this.router.routingParameter(RoutingParameter[name]) >= 0)) {
      throw new Error(`invariant: ${name} has no default after ${value}`);
    }
  }

  checkParameter(name, expected) {
    const actual = this.router.routingParameter(this.Avoid.RoutingParameter[name]);
    if (actual !== expected) {
      throw new Error(`invariant: routingParameter(${name}) is ${actual}, expected ${expected}`);
    }
  }

  // getter는 장면을 바꾸지 않는다.
  readSettings() {
    const { RoutingParameter, RoutingOption } = this.Avoid;
    this.log("read every routing parameter and option");
    for (const parameter of Object.values(RoutingParameter)) {
      if (!Number.isFinite(this.router.routingParameter(parameter))) {
        throw new Error(`invariant: routingParameter(${parameter}) is not finite`);
      }
    }
    for (const option of Object.values(RoutingOption)) {
      if (typeof this.router.routingOption(option) !== "boolean") {
        throw new Error(`invariant: routingOption(${option}) is not a boolean`);
      }
    }
  }

  setRoutingOption() {
    const { RoutingOption } = this.Avoid;
    // improveHyperedgeRoutesMovingAddingAndDeletingJunctions는 api.js가 켜지 못하게 막는다.
    // libavoid가 JS 모르게 junction과 connector를 더하고 지운다.
    const names = Object.keys(RoutingOption).filter(
      (n) => n !== "improveHyperedgeRoutesMovingAddingAndDeletingJunctions",
    );
    const name = this.pick(names);
    const value = this.chance(0.5);
    this.log(`router.setRoutingOption(RoutingOption.${name}, ${value})`);
    this.router.setRoutingOption(RoutingOption[name], value);
    if (this.router.routingOption(RoutingOption[name]) !== value) {
      throw new Error(`invariant: routingOption(${name}) is not ${value}`);
    }
  }

  // -------------------------------------------------------------------------
  // shape

  registerShape(handle, name, pointCount) {
    this.shapes.push({ name, handle, pointCount, pins: [] });
    this.pendingAdds.add(handle);
    this.usedIds.add(handle.id());
  }

  addRectShape() {
    const name = this.name("s");
    const rect = this.rect();
    const options = this.addOptions();
    this.log(`${name} = router.addShape(${this.json(rect)}${options ? `, ${this.json(options)}` : ""})`);
    this.registerShape(this.router.addShape(rect, options), name, 4);
  }

  addPolygonShape() {
    const name = this.name("s");
    const points = this.polygon(this.int(3, 6));
    const options = this.addOptions();
    this.log(`${name} = router.addShape(${this.json(points)}${options ? `, ${this.json(options)}` : ""})`);
    this.registerShape(this.router.addShape(points, options), name, points.length);
  }

  moveShape() {
    const shape = this.pick(this.shapes);
    const kind = this.pick(["delta", "delta", "shape"]);
    if (kind === "delta") {
      const dx = this.int(-40, 40);
      const dy = this.int(-40, 40);
      this.log(`router.moveShape(${shape.name}, ${dx}, ${dy})`);
      this.router.moveShape(shape.handle, dx, dy);
    } else if (shape.pointCount === 4 && this.chance(0.6)) {
      const rect = this.rect();
      this.log(`router.moveShape(${shape.name}, ${this.json(rect)})`);
      this.router.moveShape(shape.handle, rect);
    } else {
      const points = this.polygon(shape.pointCount);
      this.log(`router.moveShape(${shape.name}, ${this.json(points)})`);
      this.router.moveShape(shape.handle, points);
    }
  }

  deleteShape() {
    const shape = this.pick(this.deletableObstacles(this.shapes));
    this.log(`router.deleteShape(${shape.name})`);
    this.removeObstacle(this.shapes, shape, () => this.router.deleteShape(shape.handle));
  }

  // shape나 junction을 삭제하고 모형에서 지운다. id는 다음 processTransaction()까지 묶인다.
  // id()는 삭제 뒤에 부를 수 없으므로 먼저 읽는다.
  removeObstacle(list, item, remove) {
    const id = item.handle.id();
    remove();
    list.splice(list.indexOf(item), 1);
    this.retiringIds.push(id);
    this.deleted.push({ name: item.name, handle: item.handle });
    for (const pin of item.pins ?? []) this.deleted.push(pin);
  }

  addPin() {
    const shape = this.pick(this.shapes);
    const name = this.name("p");
    const proportional = this.chance(0.8);
    const pin = {
      classId: this.int(1, 3),
      x: proportional ? this.pick([0, 0.25, 0.5, 0.75, 1, this.rng()]) : this.int(0, 40),
      y: proportional ? this.pick([0, 0.25, 0.5, 0.75, 1, this.rng()]) : this.int(0, 40),
    };
    if (!proportional) pin.proportional = false;
    if (this.chance(0.2)) pin.insideOffset = this.int(0, 5);
    const directions = this.directions();
    if (directions !== undefined) pin.directions = directions;
    this.log(`${name} = ${shape.name}.addPin(${this.json(pin)})`);
    shape.pins.push({ name, handle: shape.handle.addPin(pin), classId: pin.classId });
  }

  pickPin() {
    const shape = this.pick(this.shapes.filter((s) => s.pins.length > 0));
    return { shape, pin: this.pick(shape.pins) };
  }

  deletePin() {
    const { shape, pin } = this.pickPin();
    this.log(`${pin.name}.delete()`);
    pin.handle.delete();
    shape.pins.splice(shape.pins.indexOf(pin), 1);
    this.deleted.push(pin);
  }

  setConnectionCost() {
    const { pin } = this.pickPin();
    const cost = this.pick([0, this.int(1, 10), this.int(10, 500)]);
    this.log(`${pin.name}.setConnectionCost(${cost})`);
    pin.handle.setConnectionCost(cost);
  }

  setExclusive() {
    const { pin } = this.pickPin();
    const exclusive = this.chance(0.5);
    this.log(`${pin.name}.setExclusive(${exclusive})`);
    pin.handle.setExclusive(exclusive);
  }

  updatePinPosition() {
    const { pin } = this.pickPin();
    const position = { x: this.pick([0, 0.5, 1, this.rng()]), y: this.pick([0, 0.5, 1, this.rng()]) };
    this.log(`${pin.name}.updatePosition(${this.json(position)})`);
    pin.handle.updatePosition(position);
  }

  // -------------------------------------------------------------------------
  // junction

  addJunction() {
    const name = this.name("j");
    const position = this.point();
    const options = this.addOptions();
    this.log(`${name} = router.addJunction(${this.json(position)}${options ? `, ${this.json(options)}` : ""})`);
    const handle = this.router.addJunction(position, options);
    this.junctions.push({ name, handle });
    this.pendingAdds.add(handle);
    this.usedIds.add(handle.id());
  }

  moveJunction() {
    const junction = this.pick(this.junctions);
    if (this.chance(0.5)) {
      const position = this.point();
      this.log(`router.moveJunction(${junction.name}, ${this.json(position)})`);
      this.router.moveJunction(junction.handle, position);
    } else {
      const dx = this.int(-40, 40);
      const dy = this.int(-40, 40);
      this.log(`router.moveJunction(${junction.name}, ${dx}, ${dy})`);
      this.router.moveJunction(junction.handle, dx, dy);
    }
  }

  deleteJunction() {
    const junction = this.pick(this.deletableObstacles(this.junctions));
    this.log(`router.deleteJunction(${junction.name})`);
    this.removeObstacle(this.junctions, junction, () => this.router.deleteJunction(junction.handle));
  }

  setPositionFixed() {
    const junction = this.pick(this.junctions);
    const fixed = this.chance(0.5);
    this.log(`${junction.name}.setPositionFixed(${fixed})`);
    junction.handle.setPositionFixed(fixed);
  }

  // -------------------------------------------------------------------------
  // connector

  recordEnd(handle, end, isSource) {
    let ends = this.pendingEnds.get(handle);
    if (!ends) this.pendingEnds.set(handle, (ends = { source: null, destination: null }));
    ends[isSource ? "source" : "destination"] = end.target;
  }

  addConnector() {
    const name = this.name("c");
    const source = this.end();
    const destination = this.end();
    const options = this.addOptions();
    this.log(
      `${name} = router.addConnector(${source.text}, ${destination.text}${options ? `, ${this.json(options)}` : ""})`,
    );
    const handle = this.router.addConnector(source.value, destination.value, options);
    this.conns.push({ name, handle, routed: false, fixed: null });
    this.usedIds.add(handle.id());
    this.recordEnd(handle, source, true);
    this.recordEnd(handle, destination, false);
  }

  setEnd(isSource) {
    const conn = this.pick(this.conns);
    const end = this.end();
    const method = isSource ? "setSource" : "setDest";
    this.log(`${conn.name}.${method}(${end.text})`);
    conn.handle[method](end.value);
    this.recordEnd(conn.handle, end, isSource);
  }

  // connector를 모형에서 지우고 remove()로 삭제한다. callback 안에서도 부른다.
  // id()는 삭제 뒤에 부를 수 없으므로 모형을 먼저 고친다.
  removeConn(conn, remove) {
    this.conns.splice(this.conns.indexOf(conn), 1);
    this.usedIds.delete(conn.handle.id());
    this.pendingEnds.delete(conn.handle);
    this.deleted.push(conn);
    remove();
  }

  deleteConnector() {
    const conn = this.pick(this.conns);
    // conn.delete()와 router.deleteConnector()는 같은 경로다. 둘 다 쓴다.
    if (this.chance(0.5)) {
      this.log(`router.deleteConnector(${conn.name})`);
      this.removeConn(conn, () => this.router.deleteConnector(conn.handle));
    } else {
      this.log(`${conn.name}.delete()`);
      this.removeConn(conn, () => conn.handle.delete());
    }
  }

  setRoutingCheckpoints() {
    const conn = this.pick(this.conns);
    const checkpoints = [];
    for (let i = this.pick([0, 1, 1, 2, 3]); i > 0; i--) {
      const checkpoint = this.point();
      const arrival = this.directions();
      const departure = this.directions();
      if (arrival !== undefined) checkpoint.arrival = arrival;
      if (departure !== undefined) checkpoint.departure = departure;
      checkpoints.push(checkpoint);
    }
    this.log(`${conn.name}.setRoutingCheckpoints(${this.json(checkpoints)})`);
    conn.handle.setRoutingCheckpoints(checkpoints);
  }

  setRoutingType() {
    const { ConnType } = this.Avoid;
    const conn = this.pick(this.conns);
    const name = this.pick(Object.keys(ConnType));
    this.log(`${conn.name}.setRoutingType(ConnType.${name})`);
    conn.handle.setRoutingType(ConnType[name]);
  }

  // -------------------------------------------------------------------------
  // 고정 경로

  // 임의의 점 2~6개, 수평·수직 segment만 쓰는 계단, 다른 connector의 현재 경로 중 하나.
  // 같은 점의 반복과 다른 경로와 겹치는 구간이 나온다.
  fixedRoute() {
    const kind = this.pick(["any", "orthogonal", "orthogonal", "copy"]);
    if (kind === "copy" && this.conns.length > 0) {
      const route = this.pick(this.conns)
        .handle.displayRoute()
        .map(({ x, y }) => ({ x, y }));
      if (route.length >= 2) return route;
    }
    const points = [this.point()];
    for (let i = this.int(1, 5); i > 0; i--) {
      const last = points.at(-1);
      const next = this.chance(0.08) ? { ...last } : this.point();
      if (kind === "orthogonal") {
        if (this.chance(0.5)) next.x = last.x;
        else next.y = last.y;
      }
      points.push(next);
    }
    return points;
  }

  // 호출과 모형 갱신. callback 안에서도 부른다.
  applyFixedRoute(conn, route) {
    conn.handle.setFixedRoute(route);
    // 대기 중인 끝 변경은 두 점으로 바뀐다. 이 connector가 가리키는 대상이 없어진다.
    this.pendingEnds.set(conn.handle, { source: null, destination: null });
    conn.routed = true;
    conn.fixed = this.json(conn.handle.displayRoute());
    this.checkFixed(conn);
  }

  // 경로가 없는 connector는 거부한다. 두 끝이 같은 pin을 쓰면 처리 뒤에도 경로가
  // 1점일 수 있어, displayRoute()가 2점 미만이면 거부도 받아들인다.
  applyFixedExistingRoute(conn) {
    const text = `${conn.name}.setFixedExistingRoute()`;
    if (!conn.routed) {
      this.expectRejected(text, Error, () => conn.handle.setFixedExistingRoute());
      this.checkFixed(conn);
      return;
    }
    this.log(text);
    const before = this.json(conn.handle.displayRoute());
    try {
      conn.handle.setFixedExistingRoute();
    } catch (error) {
      if (conn.handle.displayRoute().length >= 2 || !/processTransaction\(\) first/.test(error.message)) throw error;
      return;
    }
    conn.fixed = before;
    this.checkFixed(conn);
  }

  applyClearFixedRoute(conn) {
    conn.handle.clearFixedRoute();
    conn.fixed = null;
    this.checkFixed(conn);
  }

  setFixedRoute() {
    const conn = this.pick(this.conns);
    const route = this.fixedRoute();
    this.log(`${conn.name}.setFixedRoute(${this.json(route)})`);
    this.applyFixedRoute(conn, route);
  }

  setFixedExistingRoute() {
    this.applyFixedExistingRoute(this.pick(this.conns));
  }

  clearFixedRoute() {
    const conn = this.pick(this.conns.filter((c) => c.fixed !== null));
    this.log(`${conn.name}.clearFixedRoute()`);
    this.applyClearFixedRoute(conn);
  }

  rejectBadRoute() {
    const { handle, name } = this.pick(this.conns);
    const [text, ErrorType, route] = this.pick([
      ["[]", RangeError, []],
      ["[one point]", RangeError, [this.point()]],
      ["{ x: 0, y: 0 }", TypeError, { x: 0, y: 0 }],
      ["[point, { x: NaN, y: 0 }]", TypeError, [this.point(), { x: NaN, y: 0 }]],
    ]);
    this.expectRejected(`${name}.setFixedRoute(${text})`, ErrorType, () => handle.setFixedRoute(route));
  }

  setCallback() {
    const conn = this.pick(this.conns);
    const kind = this.pick([
      "readRoute",
      "readRoute",
      "deleteOther",
      "deleteSelf",
      "throwMarker",
      "fixRoute",
      "fixExisting",
      "clearFixed",
    ]);
    const callback = this.callback(conn, kind);
    this.log(`${conn.name}.setCallback(${callback.text})`);
    conn.handle.setCallback(callback.fn);
  }

  // callback 종류. connector가 다시 라우팅될 때마다 실행된다.
  callback(conn, kind) {
    if (kind === "readRoute") {
      return {
        text: "readRoute",
        fn: (c) => {
          const route = c.displayRoute();
          if (!route.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))) {
            throw new Error(`callback of ${conn.name}: non-finite route ${this.json(route)}`);
          }
        },
      };
    }
    if (kind === "deleteOther") {
      // 대상은 등록할 때 정한다. 같은 기록은 같은 대상을 지운다.
      const others = this.conns.filter((c) => c !== conn);
      const target = others.length > 0 ? this.pick(others) : undefined;
      return {
        text: `deleteOther(${target?.name ?? "none"})`,
        fn: () => {
          if (!target || !this.conns.includes(target)) return;
          this.log(`  [callback ${conn.name}] ${target.name}.delete()`);
          this.removeConn(target, () => target.handle.delete());
        },
      };
    }
    if (kind === "deleteSelf") {
      return {
        text: "deleteSelf",
        fn: (c) => {
          this.log(`  [callback ${conn.name}] ${conn.name}.delete()`);
          this.removeConn(conn, () => c.delete());
        },
      };
    }
    if (kind === "fixRoute" || kind === "fixExisting" || kind === "clearFixed") {
      // 대상과 경로는 등록할 때 정한다.
      const target = this.pick(this.conns);
      const route = kind === "fixRoute" ? this.fixedRoute() : undefined;
      const text = `${kind}(${target.name}${route ? `, ${this.json(route)}` : ""})`;
      return {
        text,
        fn: () => {
          if (!this.conns.includes(target)) return;
          this.log(`  [callback ${conn.name}] ${text}`);
          if (kind === "fixRoute") this.applyFixedRoute(target, route);
          else if (kind === "fixExisting") this.applyFixedExistingRoute(target);
          else this.applyClearFixedRoute(target);
        },
      };
    }
    return {
      text: "throwMarker",
      fn: () => {
        const error = new Error(`marker from ${conn.name}`);
        this.markers.push(error);
        throw error;
      },
    };
  }

  // -------------------------------------------------------------------------
  // 거부 연산. 기대한 오류 타입을 던지고 module이 살아 있어야 한다.

  expectRejected(text, ErrorType, call) {
    this.log(`expect ${ErrorType.name}: ${text}`);
    let error;
    try {
      call();
    } catch (e) {
      error = e;
    }
    if (this.Avoid.abortReason !== undefined) {
      throw new Error(`rejected call aborted the module: ${text}`, { cause: error });
    }
    if (!(error instanceof Error) || error.name !== ErrorType.name) {
      throw new Error(
        `expected ${ErrorType.name} from ${text}, got ${error === undefined ? "no error" : `${error.name}: ${error.message}`}`,
        { cause: error },
      );
    }
  }

  rejectDeletePendingAdd() {
    const item = this.pick(this.pendingAddsLive());
    const isShape = this.shapes.includes(item);
    if (this.chance(0.5)) {
      this.expectRejected(`${item.name}.delete()`, Error, () => item.handle.delete());
    } else {
      const method = isShape ? "deleteShape" : "deleteJunction";
      this.expectRejected(`router.${method}(${item.name})`, Error, () => this.router[method](item.handle));
    }
  }

  rejectDeletePendingTarget() {
    const item = this.pick(this.pendingTargetsOnly());
    this.expectRejected(`${item.name}.delete()`, Error, () => item.handle.delete());
  }

  rejectMoveWrongPointCount() {
    const shape = this.pick(this.shapes);
    let count = this.int(3, 6);
    if (count === shape.pointCount) count = count === 6 ? 3 : count + 1;
    if (count === 4 && this.chance(0.5)) {
      // 사각형 인자는 4점이다. 4점이 아닌 shape에만 쓴다.
      const rect = this.rect();
      this.expectRejected(`router.moveShape(${shape.name}, ${this.json(rect)})`, RangeError, () =>
        this.router.moveShape(shape.handle, rect),
      );
      return;
    }
    const points = this.polygon(count);
    this.expectRejected(`router.moveShape(${shape.name}, ${this.json(points)})`, RangeError, () =>
      this.router.moveShape(shape.handle, points),
    );
  }

  rejectUsedId() {
    // 2^31 - 1을 넘는 id는 libavoid가 정한 것이다. 인자로는 RangeError라 여기서 고르지 않는다.
    const id = this.pick([...this.usedIds].filter((used) => used <= 0x7fffffff));
    const kind = this.pick(["shape", "junction", "connector"]);
    if (kind === "shape") {
      const rect = this.rect();
      this.expectRejected(`router.addShape(${this.json(rect)}, { id: ${id} })`, Error, () =>
        this.router.addShape(rect, { id }),
      );
    } else if (kind === "junction") {
      const position = this.point();
      this.expectRejected(`router.addJunction(${this.json(position)}, { id: ${id} })`, Error, () =>
        this.router.addJunction(position, { id }),
      );
    } else {
      const a = this.point();
      const b = this.point();
      this.expectRejected(`router.addConnector(${this.json(a)}, ${this.json(b)}, { id: ${id} })`, Error, () =>
        this.router.addConnector(a, b, { id }),
      );
    }
  }

  rejectNaN() {
    const { router } = this;
    const choices = [
      [
        "router.addShape({ x: NaN, y: 0, width: 10, height: 10 })",
        () => router.addShape({ x: NaN, y: 0, width: 10, height: 10 }),
      ],
      ["router.addJunction({ x: 0, y: NaN })", () => router.addJunction({ x: 0, y: NaN })],
      [
        "router.addConnector({ x: NaN, y: 0 }, { x: 1, y: 1 })",
        () => router.addConnector({ x: NaN, y: 0 }, { x: 1, y: 1 }),
      ],
    ];
    if (this.shapes.length > 0) {
      const shape = this.pick(this.shapes);
      choices.push([`router.moveShape(${shape.name}, NaN, 0)`, () => router.moveShape(shape.handle, NaN, 0)]);
      choices.push([
        `${shape.name}.addPin({ classId: 1, x: NaN, y: 0 })`,
        () => shape.handle.addPin({ classId: 1, x: NaN, y: 0 }),
      ]);
    }
    if (this.junctions.length > 0) {
      const junction = this.pick(this.junctions);
      choices.push([
        `router.moveJunction(${junction.name}, { x: NaN, y: 0 })`,
        () => router.moveJunction(junction.handle, { x: NaN, y: 0 }),
      ]);
    }
    if (this.conns.length > 0) {
      const conn = this.pick(this.conns);
      choices.push([`${conn.name}.setDest({ x: 0, y: NaN })`, () => conn.handle.setDest({ x: 0, y: NaN })]);
      choices.push([
        `${conn.name}.setRoutingCheckpoints([{ x: NaN, y: 0 }])`,
        () => conn.handle.setRoutingCheckpoints([{ x: NaN, y: 0 }]),
      ]);
    }
    const pins = this.allPins();
    if (pins.length > 0) {
      const pin = this.pick(pins);
      choices.push([`${pin.name}.setConnectionCost(NaN)`, () => pin.handle.setConnectionCost(NaN)]);
    }
    choices.push([
      "router.setRoutingParameter(RoutingParameter.segmentPenalty, NaN)",
      () => router.setRoutingParameter(this.Avoid.RoutingParameter.segmentPenalty, NaN),
    ]);
    const [text, call] = this.pick(choices);
    this.expectRejected(text, TypeError, call);
  }

  rejectBadEnum() {
    const { router, Avoid } = this;
    const choices = [
      ["router.setRoutingParameter(99, 1)", RangeError, () => router.setRoutingParameter(99, 1)],
      ["router.setRoutingParameter(undefined, 1)", TypeError, () => router.setRoutingParameter(undefined, 1)],
      ["router.setRoutingOption(-1, true)", RangeError, () => router.setRoutingOption(-1, true)],
      ["new Avoid.Router(0)", RangeError, () => new Avoid.Router(0)],
      ["router.routingParameter(99)", RangeError, () => router.routingParameter(99)],
      ["router.routingOption(undefined)", TypeError, () => router.routingOption(undefined)],
    ];
    if (this.conns.length > 0) {
      const conn = this.pick(this.conns);
      choices.push([`${conn.name}.setRoutingType(3)`, RangeError, () => conn.handle.setRoutingType(3)]);
      choices.push([
        `${conn.name}.setRoutingType("orthogonal")`,
        TypeError,
        () => conn.handle.setRoutingType("orthogonal"),
      ]);
    }
    const [text, ErrorType, call] = this.pick(choices);
    this.expectRejected(text, ErrorType, call);
  }

  rejectDeletedHandle() {
    const { router } = this;
    const item = this.pick(this.deleted);
    const { handle } = item;
    const { ShapeRef, JunctionRef, ConnRef } = this.Avoid;
    const choices = [[`${item.name}.delete()`, () => handle.delete()]];
    if (handle instanceof ShapeRef) {
      choices.push([`${item.name}.position()`, () => handle.position()]);
      choices.push([`router.moveShape(${item.name}, 1, 1)`, () => router.moveShape(handle, 1, 1)]);
      choices.push([
        `${item.name}.addPin({ classId: 1, x: 0, y: 0 })`,
        () => handle.addPin({ classId: 1, x: 0, y: 0 }),
      ]);
      choices.push([
        `router.addConnector({ shape: ${item.name}, pin: 1 }, { x: 0, y: 0 })`,
        () => router.addConnector({ shape: handle, pin: 1 }, { x: 0, y: 0 }),
      ]);
    } else if (handle instanceof JunctionRef) {
      choices.push([`router.moveJunction(${item.name}, 1, 1)`, () => router.moveJunction(handle, 1, 1)]);
      choices.push([`${item.name}.setPositionFixed(true)`, () => handle.setPositionFixed(true)]);
      choices.push([
        `router.addConnector({ junction: ${item.name} }, { x: 0, y: 0 })`,
        () => router.addConnector({ junction: handle }, { x: 0, y: 0 }),
      ]);
    } else if (handle instanceof ConnRef) {
      choices.push([`${item.name}.displayRoute()`, () => handle.displayRoute()]);
      choices.push([`${item.name}.hasFixedRoute()`, () => handle.hasFixedRoute()]);
      choices.push([`${item.name}.setFixedExistingRoute()`, () => handle.setFixedExistingRoute()]);
      choices.push([`${item.name}.clearFixedRoute()`, () => handle.clearFixedRoute()]);
      choices.push([`${item.name}.setSource({ x: 0, y: 0 })`, () => handle.setSource({ x: 0, y: 0 })]);
      choices.push([`router.deleteConnector(${item.name})`, () => router.deleteConnector(handle)]);
    } else {
      choices.push([`${item.name}.setExclusive(true)`, () => handle.setExclusive(true)]);
      choices.push([`${item.name}.position()`, () => handle.position()]);
    }
    const [text, call] = this.pick(choices);
    this.expectRejected(text, Error, call);
  }

  // -------------------------------------------------------------------------
  // 끝

  finish() {
    this.processTransaction();
    const handles = this.allHandles();
    this.log("router.delete()");
    this.router.delete();
    if (this.Avoid.abortReason !== undefined) throw new Error(`router.delete() aborted: ${this.Avoid.abortReason}`);
    if (!this.router.isDeleted()) throw new Error("invariant: router.isDeleted() is false after router.delete()");
    for (const item of handles) {
      if (!item.handle.isDeleted())
        throw new Error(`invariant: ${item.name}.isDeleted() is false after router.delete()`);
    }
  }
}
