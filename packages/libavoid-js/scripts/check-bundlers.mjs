// 배포 tarball을 webpack, Vite, esbuild로 browser bundle로 묶고, Chromium에서 실제로 동작하는지 검사한다.
// - tarball을 workspace 밖의 임시 디렉터리에 설치한다. 번들러는 이 workspace의 것을 쓰고, 패키지는 임시 디렉터리 기준으로 해석한다.
// - 번들이 `libavoid.wasm`을 해석해 받아 오고, 장애물을 피하는 connector 하나를 routing하는지 본다.
//   `load()`에 인자를 넘기지 않는다. 번들 안의 JS가 wasm 위치를 스스로 찾아야 한다.
// - webpack과 Vite는 wasm을 asset으로 직접 내보내야 한다. esbuild는 내보내지 않아 스크립트가 출력 폴더에 복사한다.
//   사용자 안내는 `docs/troubleshooting.md`의 "The wasm file is not found" 절이다.
// - production build 결과만 본다. 번들러의 dev server는 검사하지 않는다.
// - 이 스크립트는 검사 대상을 만들지 않는다. `dist`가 없으면 먼저 `pnpm build`를 하라고 알리고 멈춘다.
// - Playwright의 chromium이 설치돼 있어야 한다.
// - 사용: `node scripts/check-bundlers.mjs [tarball 경로]`.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { extname, join, sep } from "node:path";

import * as esbuild from "esbuild";
import { chromium } from "playwright";
import { build as viteBuild } from "vite";
import webpack from "webpack";

import { resolveTarball } from "./pack-tarball.mjs";

const PACKAGE_NAME = "@cp949/libavoid-js";
// 페이지가 결과를 남길 때까지 기다리는 시간(ms)이다.
const RESULT_TIMEOUT = 30_000;
const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  // WebAssembly.instantiateStreaming은 이 MIME type만 받는다.
  ".wasm": "application/wasm",
};

// 번들 대상. 두 끝점을 잇는 직선을 장애물이 가로막으므로 경로의 점은 3개 이상이어야 한다.
const ENTRY_SOURCE = `import { AvoidLib } from "${PACKAGE_NAME}";

async function route() {
  await AvoidLib.load();
  const Avoid = AvoidLib.getInstance();
  const router = new Avoid.Router(Avoid.RouterFlag.PolyLineRouting);
  router.addShape({ x: 40, y: -20, width: 20, height: 40 });
  const connector = router.addConnector({ x: 0, y: 0 }, { x: 100, y: 0 });
  const processed = router.processTransaction();
  const points = connector.displayRoute().map(({ x, y }) => ({ x, y }));
  router.delete();
  const isAt = (point, x, y) => point?.x === x && point?.y === y;
  const ok = processed === true && points.length >= 3 && isAt(points[0], 0, 0) && isAt(points.at(-1), 100, 0);
  return { ok, points };
}

route().then(
  (result) => {
    globalThis.__result = result;
  },
  (error) => {
    console.error(String(error?.stack ?? error));
    globalThis.__result = { ok: false, points: [] };
  },
);
`;

// 각 번들러는 `outDir`에 index.html과 그것이 불러오는 파일을 남긴다.
const BUNDLERS = [
  { name: "webpack", bundle: bundleWithWebpack },
  { name: "vite", bundle: bundleWithVite },
  { name: "esbuild", bundle: bundleWithEsbuild },
];

await main();

async function main() {
  const tmp = mkdtempSync(join(tmpdir(), "libavoid-js-bundlers-"));
  let browser;
  try {
    const tarball = resolveTarball(process.argv[2], tmp);
    install(tmp, tarball);
    writeFileSync(join(tmp, "entry.mjs"), ENTRY_SOURCE);
    browser = await chromium.launch();

    // 한 번들러의 실패가 다른 번들러의 결과를 가리지 않게 모두 검사한다.
    const failed = [];
    for (const { name, bundle } of BUNDLERS) {
      try {
        const outDir = join(tmp, `out-${name}`);
        await bundle(tmp, outDir);
        const { points, wasmPaths } = await runInBrowser(browser, outDir);
        console.log(`ok - ${name}: wasm ${wasmPaths.join(", ")}, 경로의 점 ${points.length}개`);
      } catch (error) {
        console.error(`실패 - ${name}: ${error.message}`);
        failed.push(name);
      }
    }

    if (failed.length > 0) {
      console.error(`번들러 소비 검사 실패: ${failed.join(", ")}`);
      process.exitCode = 1;
    } else {
      console.log("번들러 소비 검사 통과");
    }
  } catch (error) {
    console.error(`번들러 소비 검사 준비에 실패했다: ${error.message}`);
    process.exitCode = 1;
  } finally {
    await cleanUp("browser 닫기", () => browser?.close());
    await cleanUp("임시 디렉터리 삭제", () => rmSync(tmp, { recursive: true, force: true }));
  }
}

/**
 * 정리 단계 하나를 실행한다. 실패해도 던지지 않아 다음 정리 단계가 실행된다.
 * 실패는 알리고 종료 코드를 1로 둔다.
 */
async function cleanUp(what, step) {
  try {
    await step();
  } catch (error) {
    console.error(`${what}에 실패했다: ${error?.message ?? error}`);
    process.exitCode = 1;
  }
}

function install(tmp, tarball) {
  writeFileSync(join(tmp, "package.json"), JSON.stringify({ name: "bundler-check", private: true, type: "module" }));
  console.log(`설치: ${tarball}`);
  execFileSync("npm", ["install", "--no-audit", "--no-fund", "--ignore-scripts", tarball], {
    cwd: tmp,
    stdio: "inherit",
  });
}

async function bundleWithWebpack(tmp, outDir) {
  const compiler = webpack({
    mode: "production",
    context: tmp,
    entry: "./entry.mjs",
    output: { path: outDir },
    target: "web",
  });
  let buildError;
  try {
    await new Promise((resolve, reject) => {
      compiler.run((error, stats) => {
        if (error) reject(error);
        else if (stats.hasErrors()) reject(new Error(stats.toString({ all: false, errors: true })));
        else resolve();
      });
    });
  } catch (error) {
    buildError = error;
  }
  // build가 실패해도 compiler를 닫는다. 닫기 오류는 build 오류를 가리지 않는다.
  const closeError = await new Promise((resolve) => compiler.close(resolve));
  if (buildError) throw buildError;
  if (closeError) throw closeError;
  writeHtml(outDir, '<script defer src="./main.js"></script>');
}

async function bundleWithVite(tmp, outDir) {
  writeFileSync(join(tmp, "index.html"), html('<script type="module" src="./entry.mjs"></script>'));
  // configFile: false: 소비자 설정 없이 기본값으로 build한다.
  await viteBuild({ root: tmp, configFile: false, logLevel: "warn", build: { outDir } });
}

async function bundleWithEsbuild(tmp, outDir) {
  await esbuild.build({
    absWorkingDir: tmp,
    entryPoints: ["entry.mjs"],
    outfile: join(outDir, "bundle.js"),
    bundle: true,
    format: "esm",
    platform: "browser",
    logLevel: "warning",
  });
  // esbuild는 `new URL("libavoid.wasm", import.meta.url)`을 그대로 두고 asset을 내보내지 않는다.
  // 문서대로 출력 JS 옆에 복사한다. esbuild가 이름과 관계없이 wasm을 내보내기 시작하면 아래 단언이 알린다.
  const emitted = readdirSync(outDir, { recursive: true }).filter((file) => String(file).endsWith(".wasm"));
  assert.deepEqual(
    emitted,
    [],
    `esbuild가 wasm을 내보냈다(${emitted.join(", ")}). 이 복사 단계와 사용자 문서를 고친다`,
  );
  const wasm = join(outDir, "libavoid.wasm");
  copyFileSync(createRequire(join(tmp, "package.json")).resolve(`${PACKAGE_NAME}/libavoid.wasm`), wasm);
  writeHtml(outDir, '<script type="module" src="./bundle.js"></script>');
}

function writeHtml(outDir, script) {
  writeFileSync(join(outDir, "index.html"), html(script));
}

function html(script) {
  // 빈 icon을 지정해 favicon 404가 요청 실패 목록에 섞이지 않게 한다.
  return `<!doctype html>\n<meta charset="utf-8" />\n<link rel="icon" href="data:," />\n${script}\n`;
}

/**
 * `outDir`을 서빙해 Chromium으로 열고, 페이지의 `__result`가 성공인지 본다.
 * 실패하면 콘솔 오류와 실패한 요청의 URL을 담은 오류를 던진다.
 */
async function runInBrowser(browser, outDir) {
  // page를 먼저 연다. 서버를 연 뒤에 실패하면 서버가 닫히지 않아 프로세스가 끝나지 않는다.
  const page = await browser.newPage();
  let server;
  try {
    server = await serve(outDir);
  } catch (error) {
    await cleanUp("page 닫기", () => page.close());
    throw error;
  }
  const consoleErrors = [];
  const failedRequests = [];
  const wasmPaths = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(String(error.stack ?? error)));
  page.on("requestfailed", (request) => failedRequests.push(`${request.url()} (${request.failure()?.errorText})`));
  page.on("response", (response) => {
    const { pathname } = new URL(response.url());
    if (response.status() >= 400) failedRequests.push(`${response.url()} (HTTP ${response.status()})`);
    else if (pathname.endsWith(".wasm")) wasmPaths.push(pathname);
  });

  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
    await page.waitForFunction(() => globalThis.__result !== undefined, undefined, { timeout: RESULT_TIMEOUT });
    const result = await page.evaluate(() => globalThis.__result);
    assert.ok(result.ok, `routing 결과가 다르다: ${JSON.stringify(result.points)}`);
    // 서버에서 받은 wasm으로 동작했는지 본다. data URL로 넣은 wasm은 여기서 걸린다.
    assert.ok(wasmPaths.length > 0, "서버에서 .wasm 파일을 받지 않았다");
    return { points: result.points, wasmPaths };
  } catch (error) {
    const list = (items) => (items.length === 0 ? " 없음" : items.map((item) => `\n    ${item}`).join(""));
    throw new Error(`${error.message}\n  콘솔 오류:${list(consoleErrors)}\n  실패한 요청:${list(failedRequests)}`);
  } finally {
    // 서버를 닫지 못하면 프로세스가 끝나지 않는다. page 닫기가 실패해도 서버는 닫는다.
    await cleanUp("page 닫기", () => page.close());
    await cleanUp("서버 닫기", () => {
      server.closeAllConnections();
      server.close();
    });
  }
}

/** `root` 아래의 파일만 내주는 정적 서버를 임의 포트에 연다. */
async function serve(root) {
  const server = createServer(async (request, response) => {
    // URL 파싱이 `..` 조각을 정리한다. 인코딩된 조각까지 막으려고 decode 뒤의 경로가 root 안인지 다시 본다.
    try {
      const file = join(root, decodeURIComponent(new URL(request.url, "http://localhost").pathname));
      assert.ok(file.startsWith(root + sep));
      const body = await readFile(file);
      response.writeHead(200, { "Content-Type": CONTENT_TYPES[extname(file)] ?? "application/octet-stream" });
      response.end(body);
    } catch {
      response.writeHead(404);
      response.end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return server;
}
