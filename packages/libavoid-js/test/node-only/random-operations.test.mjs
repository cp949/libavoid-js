// seed 고정 무작위 연산 시험(Node 전용: 환경 변수와 node:fs를 쓴다).
//
// test/random-operations.mjs의 runRandomOperations()가 공개 API 연산을 seed로 정한
// 순서로 실행하고 abort와 불변식 위반을 찾는다. 실패 메시지에 seed, 단계, 최근 연산이 있다.
//
// seed마다 createAvoidLib()로 새 module을 만든다. 한 seed의 abort가 다른 seed를 망치지 않는다.
//
// 실행 범위(환경 변수):
//  - LIBAVOID_RANDOM_SEEDS: seed 범위 `1-2000` 또는 seed 하나 `17`. 기본 `1-30`.
//  - LIBAVOID_RANDOM_STEPS: seed마다 실행할 연산 수. 기본 150.
//
// 긴 탐색:
//   LIBAVOID_RANDOM_SEEDS=1-2000 pnpm --filter @cp949/libavoid-js test:node test/node-only/random-operations.test.mjs
import { readFile } from "node:fs/promises";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { createAvoidLib } from "../../dist/index-node.mjs";
import { runRandomOperations } from "../random-operations.mjs";

function seedRange(text) {
  const match = /^(\d+)(?:-(\d+))?$/.exec(text.trim());
  if (!match) throw new Error(`LIBAVOID_RANDOM_SEEDS: expected "<first>-<last>" or "<seed>", got "${text}"`);
  const first = Number(match[1]);
  const last = Number(match[2] ?? match[1]);
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

const SEEDS = seedRange(process.env.LIBAVOID_RANDOM_SEEDS ?? "1-30");
const STEPS = Number(process.env.LIBAVOID_RANDOM_STEPS ?? 150);

// wasm은 파일마다 한 번 compile하고, seed마다 instantiate만 한다.
const wasm = await WebAssembly.compile(await readFile(new URL("../../dist/libavoid.wasm", import.meta.url)));

describe("seed 고정 무작위 연산", () => {
  it.for(SEEDS)("seed %d의 무작위 연산은 abort 없이 불변식을 지킨다", async (seed) => {
    // callback 표식 오류의 두 번째부터와 libavoid 경고가 console.error로 나온다.
    // abort 이유는 실패 메시지에 들어간다.
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    onTestFinished(() => error.mockRestore());
    const Avoid = await createAvoidLib({ wasm });

    const { ops } = runRandomOperations(Avoid, { seed, steps: STEPS });

    expect(ops.length).toBeGreaterThan(STEPS);
    expect(Avoid.abortReason).toBeUndefined();
  });
});
