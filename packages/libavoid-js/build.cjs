const fs = require("fs");
const path = require("path");
const esbuild = require("esbuild");

// .mjs for better node.js support
const builds = [
  { entrypoint: "index", extension: ".js", format: "esm", platform: "browser" },
  { entrypoint: "index-node", extension: ".mjs", format: "esm", platform: "node" },
];

// esbuild가 번들에 넣지 않는 wasm과 source map을 출력 폴더에 복사한다.
// 원본이 없으면 여기서 예외가 나서 build가 실패한다.
const assets = [
  ["src/generated/libavoid.wasm", "dist"],
  ["debug-src/generated/libavoid.wasm", "debug-dist"],
  ["debug-src/generated/libavoid.wasm.map", "debug-dist"],
];
for (const [source, outdir] of assets) {
  fs.mkdirSync(outdir, { recursive: true });
  fs.copyFileSync(source, path.join(outdir, path.basename(source)));
}

for (const build of builds) {
  // release
  esbuild
    .build({
      entryPoints: [`src/${build.entrypoint}${build.extension}`],
      outdir: "dist",
      outExtension: {
        ".js": build.extension,
      },
      bundle: true,
      sourcemap: true,
      minify: true,
      // Keep class names (Point, Rect) readable in logs and errors.
      keepNames: true,
      splitting: build.format === "esm",
      format: build.format,
      platform: build.platform,
      external: ["module"],
    })
    .then(() => {
      fs.copyFile("./typings/libavoid.d.ts", `./dist/${build.entrypoint}.d.ts`, (err) => {
        if (err) throw err;
      });
    })
    .catch(() => process.exit(1));

  // debug
  esbuild
    .build({
      entryPoints: ["debug-src/index.js"],
      outdir: "debug-dist",
      outExtension: {
        ".js": build.extension,
      },
      bundle: true,
      minify: false,
      splitting: true,
      format: build.format,
      platform: "neutral",
      external: ["module"],
    })
    .catch(() => process.exit(1));
}
