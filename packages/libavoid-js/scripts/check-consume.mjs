// 배포 tarball을 소비자 경로로 설치해 Node에서 실제로 쓸 수 있는지 검사한다.
// - `npm pack`으로 묶은 tarball을 임시 디렉터리에 설치하고, 패키지 이름으로 import한다.
//   `exports` 맵과 `dist`까지 소비자와 같은 경로로 지난다. 워크스페이스의 `src`나 `dist`는 거치지 않는다.
// - vitest 없이 `node:assert`만 쓴다. 시험 도구의 Node 요구와 무관하게 matrix의 각 Node에서 돈다.
// - 이 스크립트는 검사 대상을 만들지 않는다. `dist`가 없으면 먼저 `pnpm build`를 하라고 알리고 멈춘다.
// - 기본은 현재 Node의 npm으로 pack한다. tarball 경로를 인자로 주면 pack을 건너뛰고 그 파일을 설치한다.
//   CI는 Node 24에서 pack한 tarball을 Node 버전별로 소비한다.
// - Node 경로만 검사한다. 브라우저 경로는 chromium 시험이 맡는다.
// - 사용: `node scripts/check-consume.mjs [tarball 경로]`.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE_NAME = "@cp949/libavoid-js";
const PACKAGE_DIR = fileURLToPath(new URL("..", import.meta.url));
// 임시 디렉터리로 복사된 자신을 검사 모드로 다시 실행하는 인자다.
const RUN_FLAG = "--run-checks";
const RUN_FILE = "consume-run.mjs";

if (process.argv[2] === RUN_FLAG) {
  await runChecks();
} else {
  prepareAndRun();
}

/** tarball을 임시 디렉터리에 설치하고, 검사 모드의 자신을 그 디렉터리에서 실행한다. */
function prepareAndRun() {
  const tmp = mkdtempSync(join(tmpdir(), "libavoid-js-consume-"));
  try {
    // 빈 인자는 pack으로 넘어가지 않고 실패한다. CI에서 tarball 경로 전달이 깨지면 matrix Node의 npm으로 몰래 pack하게 된다.
    const argument = process.argv[2];
    assert.ok(argument !== "", "tarball 경로 인자가 비었다");
    const tarball = argument === undefined ? packTarball(tmp) : resolve(argument);
    assert.ok(existsSync(tarball), `tarball이 없다: ${tarball}`);

    writeFileSync(join(tmp, "package.json"), JSON.stringify({ name: "consume-check", private: true, type: "module" }));
    console.log(`Node ${process.version}, npm ${npmVersion()}`);
    console.log(`설치: ${tarball}`);
    execFileSync("npm", ["install", "--no-audit", "--no-fund", "--ignore-scripts", tarball], {
      cwd: tmp,
      stdio: "inherit",
    });

    // 검사 코드는 임시 디렉터리 안에서 import해야 한다.
    // 저장소 안에서 import하면 패키지 자기 참조로 워크스페이스의 dist가 잡힌다.
    copyFileSync(fileURLToPath(import.meta.url), join(tmp, RUN_FILE));
    const result = spawnSync(process.execPath, [RUN_FILE, RUN_FLAG], { cwd: tmp, stdio: "inherit" });
    if (result.status !== 0) process.exitCode = result.status ?? 1;
  } catch (error) {
    console.error(`소비 검사 준비에 실패했다: ${error.message}`);
    process.exitCode = 1;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** 패키지 디렉터리를 `npm pack`으로 묶고 tarball 경로를 돌려준다. */
function packTarball(destination) {
  assert.ok(existsSync(join(PACKAGE_DIR, "dist", "index.js")), "dist/index.js가 없다. 먼저 `pnpm build`를 실행한다.");
  // --ignore-scripts: prepack 등이 빌드를 돌리거나 stdout JSON을 깨지 않게 한다.
  const output = execFileSync("npm", ["pack", "--json", "--ignore-scripts", "--pack-destination", destination], {
    cwd: PACKAGE_DIR,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
  return join(destination, JSON.parse(output)[0].filename);
}

function npmVersion() {
  return execFileSync("npm", ["--version"], { encoding: "utf8" }).trim();
}

/** 설치된 패키지를 이름으로 import해 최소 집합을 단언한다. 실패하면 비정상 종료한다. */
async function runChecks() {
  try {
    const installedDir = join("node_modules", PACKAGE_NAME);
    const installed = JSON.parse(readFileSync(join(installedDir, "package.json"), "utf8"));
    // import 형식은 package.json이 정한다. 형식이 바뀌면 이 검사의 import 방식도 고쳐야 한다.
    assert.equal(installed.type, "module", "ESM 패키지가 아니다");
    assert.ok(
      !("require" in installed.exports["."]),
      "exports에 require 조건이 생겼다. 검사에 CJS require 경로를 더한다",
    );
    // 타입 선언과 browser 조건의 파일은 Node의 import로 확인되지 않는다. `files`에서 빠지면 여기서 잡는다.
    for (const target of [installed.main, installed.types, ...Object.values(installed.exports["."])]) {
      assert.ok(existsSync(join(installedDir, target)), `package.json이 가리키는 파일이 tarball에 없다: ${target}`);
    }
    console.log("ok - exports와 types가 가리키는 파일");

    const wasmPath = fileURLToPath(import.meta.resolve(`${PACKAGE_NAME}/libavoid.wasm`));
    assert.ok(existsSync(wasmPath), `./libavoid.wasm이 가리키는 파일이 tarball에 없다: ${wasmPath}`);
    console.log("ok - ./libavoid.wasm 해석");

    const { AvoidLib } = await import(PACKAGE_NAME);
    // 인자 없이 부른다. 설치된 위치에서 wasm을 스스로 찾아야 한다.
    await AvoidLib.load();
    const Avoid = AvoidLib.getInstance();
    console.log("ok - AvoidLib.load()");

    const router = new Avoid.Router(Avoid.RouterFlag.PolyLineRouting);
    // 두 끝점을 잇는 직선을 가로막는 장애물을 둔다.
    router.addShape({ x: 40, y: -20, width: 20, height: 40 });
    const connector = router.addConnector({ x: 0, y: 0 }, { x: 100, y: 0 });
    assert.equal(router.processTransaction(), true, "processTransaction()이 true가 아니다");
    const route = connector.displayRoute().map(({ x, y }) => ({ x, y }));
    assert.ok(route.length >= 3, `장애물을 피하지 않았다: ${JSON.stringify(route)}`);
    assert.deepEqual(route[0], { x: 0, y: 0 });
    assert.deepEqual(route.at(-1), { x: 100, y: 0 });
    console.log(`ok - 장애물을 피하는 경로(점 ${route.length}개)`);

    router.delete();
    console.log("ok - router.delete()");

    console.log(`소비 검사 통과 (Node ${process.version})`);
  } catch (error) {
    console.error(`소비 검사 실패 (Node ${process.version}): ${error.stack}`);
    process.exit(1);
  }
}
