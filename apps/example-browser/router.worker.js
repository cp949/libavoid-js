// routing Worker. wasm module과 router는 이 Worker만 가진다.
// 설명: packages/libavoid-js/docs/web-worker.md
//
// 메시지 프로토콜:
//   main -> Worker  { id, type: "scene", scene }           장면 전체로 새 router를 만든다.
//                   { id, type: "move", shapeId, rect }    도형 하나를 옮긴다.
//   Worker -> main  { type: "routes", id, routes }         모든 connector의 경로.
//                   { type: "error", id, message, fatal }  fatal이면 이 Worker를 더 쓰지 않는다.
//                   { type: "abort", reason }              module이 abort했다.
// 처리를 마친 요청에는 routes나 error를 하나 보낸다.
// 답이 없는 경우(script load 실패, 끝나지 않는 routing)는 main이 onerror와 timeout으로 처리한다.
import { createAvoidLib } from "@cp949/libavoid-js";

const PIN = 1;

// onAbort는 abort한 호출이 오류를 던지기 전에 불린다.
const loading = createAvoidLib({ onAbort: (reason) => self.postMessage({ type: "abort", reason }) });
// load 실패는 요청의 답으로 알린다. 첫 요청 전에 unhandled rejection이 되지 않게 한다.
loading.catch(() => {});

let current; // { router, shapes, connectors }

self.onmessage = async ({ data: request }) => {
  let Avoid;
  try {
    // 모든 요청이 같은 promise를 기다리므로 받은 순서대로 처리한다. await 뒤의 처리는 동기다.
    Avoid = await loading;
    if (request.type === "scene") buildScene(Avoid, request.scene);
    else if (request.type === "move") moveShape(request.shapeId, request.rect);
    else throw new Error(`unknown request type: ${request.type}`);
    self.postMessage({ type: "routes", id: request.id, routes: routes() });
  } catch (error) {
    // module을 만들지 못했거나 abort했으면 이 Worker는 더 routing할 수 없다.
    const fatal = Avoid === undefined || Avoid.abortReason !== undefined;
    self.postMessage({ type: "error", id: request.id, message: String(error?.message ?? error), fatal });
  }
};

// 새 router를 다 만든 뒤에 바꾼다. 중간에 실패하면 이전 router를 그대로 둔다.
function buildScene(Avoid, scene) {
  const router = new Avoid.Router(Avoid.RouterFlag.OrthogonalRouting);
  try {
    router.setRoutingParameter(Avoid.RoutingParameter.shapeBufferDistance, 10);
    const shapes = new Map();
    for (const { id, ...rect } of scene.shapes) {
      const shape = router.addShape(rect);
      shape.addPin({ classId: PIN, x: 0.5, y: 0.5, directions: Avoid.ConnDirFlag.ConnDirAll });
      shapes.set(id, shape);
    }
    const connectors = new Map();
    for (const { id, source, target } of scene.connectors) {
      const connector = router.addConnector(
        { shape: shapes.get(source), pin: PIN },
        { shape: shapes.get(target), pin: PIN },
      );
      connectors.set(id, connector);
    }
    router.processTransaction();
    current?.router.delete();
    current = { router, shapes, connectors };
  } catch (error) {
    // abort한 module의 router는 삭제할 수 없다.
    if (Avoid.abortReason === undefined) router.delete();
    throw error;
  }
}

function moveShape(shapeId, rect) {
  const shape = current?.shapes.get(shapeId);
  if (!shape) throw new Error(`unknown shape: ${shapeId}`);
  current.router.moveShape(shape, rect);
  current.router.processTransaction();
}

// postMessage는 class instance의 prototype을 옮기지 않으므로 일반 객체로 바꿔 보낸다.
function routes() {
  return Object.fromEntries(
    [...current.connectors].map(([id, connector]) => [id, connector.displayRoute().map(({ x, y }) => ({ x, y }))]),
  );
}
