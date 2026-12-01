// 소비 검사 스크립트가 함께 쓰는 tarball 준비 함수다. `check-consume.mjs`와 `check-bundlers.mjs`가 쓴다.
// - 기본은 현재 Node의 npm으로 pack한다. tarball 경로를 받으면 pack을 건너뛰고 그 파일을 쓴다.
// - 검사 대상을 만들지 않는다. `dist`가 없으면 먼저 `pnpm build`를 하라고 알리고 멈춘다.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE_DIR = fileURLToPath(new URL("..", import.meta.url));

/**
 * 검사할 tarball의 절대 경로를 돌려준다.
 * `argument`가 없으면 `destination`에 pack한다.
 */
export function resolveTarball(argument, destination) {
  // 빈 인자는 pack으로 넘어가지 않고 실패한다. CI에서 tarball 경로 전달이 깨지면 그 job의 npm으로 몰래 pack하게 된다.
  assert.ok(argument !== "", "tarball 경로 인자가 비었다");
  const tarball = argument === undefined ? packTarball(destination) : resolve(argument);
  assert.ok(existsSync(tarball), `tarball이 없다: ${tarball}`);
  return tarball;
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
