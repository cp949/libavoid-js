import { installApi } from "./api.js";

// Emscripten module options for the `wasm` argument of load():
// - Path or URL: `locateFile` points the loader at it. Set only when given:
//   otherwise the loader uses `new URL("libavoid.wasm", import.meta.url)`,
//   which bundlers rewrite to the asset they emit.
// - WebAssembly.Module: `instantiateWasm` instantiates it instead of the loader.
//   The glue never rejects if that fails, so `failed` reports it and load()
//   races it against initialisation.
function moduleArgFor(wasm) {
  if (wasm === undefined) {
    return { moduleArg: {} };
  }
  if (typeof wasm === "string" || wasm instanceof URL) {
    const path = typeof wasm === "string" ? wasm : wasm.href;
    return {
      moduleArg: {
        locateFile: (file, prefix) => (file.endsWith(".wasm") ? path : prefix + file),
      },
    };
  }
  if (wasm instanceof WebAssembly.Module) {
    let reject;
    const failed = new Promise((_, rej) => {
      reject = rej;
    });
    return {
      failed,
      moduleArg: {
        instantiateWasm(imports, receiveInstance) {
          WebAssembly.instantiate(wasm, imports)
            .then((instance) => receiveInstance(instance, wasm))
            .catch(reject);
          return {};
        },
      },
    };
  }
  throw new TypeError("AvoidLib.load: wasm must be a path or URL string, a URL or a WebAssembly.Module");
}

export const createAvoidLibObj = (initAvoid) => {
  // 진행 중인 초기화. 그 사이의 load() 호출은 이것을 기다려, module이 하나만 만들어진다.
  let loading;

  async function initialize(lib, wasm) {
    const { moduleArg, failed } = moduleArgFor(wasm);
    const init = initAvoid(moduleArg);
    const avoidLib = await (failed ? Promise.race([init, failed]) : init);
    installApi(avoidLib);
    lib.avoidLib = avoidLib;
  }

  return {
    avoidLib: undefined,
    async load(wasm = undefined) {
      if (this.avoidLib) {
        console.log("Avoid library is already initialized");
        return;
      }
      // 실패하면 비워서 다시 시도할 수 있게 한다.
      loading ??= initialize(this, wasm).finally(() => {
        loading = undefined;
      });
      await loading;
    },

    getInstance() {
      if (!this.avoidLib) {
        throw new Error("Avoid library should be initialized before using");
      }
      return this.avoidLib;
    },
  };
};
