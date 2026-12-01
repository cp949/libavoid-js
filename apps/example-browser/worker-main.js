// router.worker.js에 장면을 보내고 경로를 받는다. 메시지 프로토콜은 그 파일의 머리 주석에 있다.
// 설명: packages/libavoid-js/docs/web-worker.md
//
// 모든 요청의 promise는 resolve나 reject로 끝난다.
// - Worker의 routes 답은 resolve하고, fatal이 아닌 error 답은 그 요청만 reject한다.
// - abort 알림, fatal error 답, Worker 오류, TIMEOUT 동안 답이 없는 경우에는
//   Worker를 terminate()하고 답을 기다리던 요청을 모두 reject한다.

// 요청 하나의 답을 기다리는 시간(ms)이다. 첫 요청의 wasm load와 앞서 보낸 요청의 처리 시간을 포함한다.
const TIMEOUT = 10_000;

const SCENE = {
  shapes: [
    { id: "a", x: 0, y: 0, width: 100, height: 50 },
    { id: "b", x: 300, y: 0, width: 100, height: 50 },
    { id: "wall", x: 170, y: -40, width: 60, height: 130 },
  ],
  connectors: [{ id: "a-b", source: "a", target: "b" }],
};

function createRoutingClient() {
  let session; // 지금 쓰는 Worker와 답을 기다리는 요청
  // 마지막으로 routing에 성공한 장면. 새 Worker에는 이것을 보낸다.
  // 실패한 변경은 넣지 않는다. abort를 일으킨 변경을 다시 보내면 또 abort한다.
  let lastScene;
  let nextId = 0;

  function discard(target, error) {
    if (target !== session) return;
    session = undefined;
    target.worker.terminate();
    for (const { reject, timer } of target.pending.values()) {
      clearTimeout(timer);
      reject(error);
    }
    target.pending.clear();
  }

  function receive(target, data) {
    // 버린 Worker의 늦은 메시지는 무시한다.
    if (target !== session) return;
    if (data.type === "abort") {
      discard(target, new Error(`libavoid aborted: ${data.reason}`));
      return;
    }
    const request = target.pending.get(data.id);
    if (!request) return;
    if (data.type === "error" && data.fatal) {
      discard(target, new Error(data.message));
      return;
    }
    target.pending.delete(data.id);
    clearTimeout(request.timer);
    if (data.type === "routes") request.resolve(data.routes);
    else request.reject(new Error(data.message));
  }

  function post(target, message) {
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      target.worker.postMessage({ ...message, id });
      // processTransaction()이 끝나지 않으면 답도 abort 알림도 없다. terminate()만 그 호출을 멈춘다.
      const timer = setTimeout(() => discard(target, new Error(`no reply within ${TIMEOUT} ms`)), TIMEOUT);
      target.pending.set(id, { resolve, reject, timer });
    });
  }

  // Worker가 없으면 새로 만들고, 마지막 장면이 있으면 먼저 보낸다.
  function connect() {
    if (session) return session;
    const worker = new Worker(new URL("./router.worker.js", import.meta.url), { type: "module" });
    const target = { worker, pending: new Map(), restored: Promise.resolve(undefined) };
    session = target;
    worker.onmessage = ({ data }) => receive(target, data);
    // script를 불러오지 못한 경우의 event에는 message가 없다.
    worker.onerror = (event) =>
      discard(target, new Error(`worker error: ${event.message || "failed to load the worker script"}`));
    worker.onmessageerror = () => discard(target, new Error("could not read a message from the worker"));
    if (lastScene) {
      target.restored = post(target, { type: "scene", scene: lastScene });
      // restore()를 부르지 않아도 unhandled rejection이 되지 않게 한다.
      target.restored.catch(() => {});
    }
    return target;
  }

  return {
    async setScene(scene) {
      const copy = structuredClone(scene);
      const routes = await post(connect(), { type: "scene", scene: copy });
      lastScene = copy;
      return routes;
    },

    async moveShape(shapeId, { x, y, width, height }) {
      const rect = { x, y, width, height };
      const routes = await post(connect(), { type: "move", shapeId, rect });
      const shapes = lastScene.shapes.map((shape) => (shape.id === shapeId ? { id: shapeId, ...rect } : shape));
      lastScene = { ...lastScene, shapes };
      return routes;
    },

    // Worker를 버린 오류 뒤에 부른다. 새 Worker에 마지막 장면을 보내고 그 경로를 돌려준다.
    // 다시 보낸 장면이 없으면 undefined다.
    // 스스로 다시 시도하지 않는다. 복구도 실패하면 호출자가 멈춘다.
    restore() {
      return connect().restored;
    },
  };
}

const output = document.querySelector("#output");

function log(line) {
  console.log(line);
  output.textContent += `${line}\n`;
}

function logRoutes(title, routes) {
  log(title);
  for (const [id, points] of Object.entries(routes ?? {})) {
    log(`  ${id}: ${points.map(({ x, y }) => `(${x}, ${y})`).join(" -> ")}`);
  }
}

async function main() {
  const client = createRoutingClient();
  try {
    logRoutes("initial routes", await client.setScene(SCENE));
    logRoutes("after moving b", await client.moveShape("b", { x: 300, y: 150, width: 100, height: 50 }));
    log("done");
  } catch (error) {
    log(`routing failed: ${error.message}`);
    logRoutes("restored routes", await client.restore());
  }
}

main().catch((error) => log(`recovery failed: ${error.message}`));
