import { installApi } from "./api.js";

// Emscripten module options for the `wasm` argument of load():
// - Path or URL: `locateFile` points the loader at it. Set only when given:
//   otherwise the loader uses `new URL("libavoid.wasm", import.meta.url)`,
//   which bundlers rewrite to the asset they emit.
// - WebAssembly.Module: `instantiateWasm` instantiates it instead of the loader.
//   The glue never rejects if that fails, so `failed` reports it and load()
//   races it against initialisation.
function moduleArgFor(wasm, caller) {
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
  throw new TypeError(`${caller}: wasm must be a path or URL string, a URL or a WebAssembly.Module`);
}

// load()의 같은 인자 판정. 문자열과 URL은 href로 비교하고 WebAssembly.Module은 같은 객체여야 한다.
function wasmKey(wasm) {
  return wasm instanceof URL ? wasm.href : wasm;
}

// abort 알림 callback을 부른다. 예외는 console.error로만 알린다.
// glue의 abort 경로 안에서 던지면 원래 abort 오류가 바뀌고 module이 abort 상태로 표시되지 않는다.
function notifyAbort(callback, ...args) {
  try {
    callback?.(...args);
  } catch (error) {
    console.error(error);
  }
}

// 새 module을 만든다. 호출마다 initAvoid()로 독립 module을 만든다.
// 초기화가 끝난 module이 abort하면 abortReason을 정하고 onAbort(reason, module)을 한 번 부른다.
// 초기화 중의 abort(wasm 파일 없음, compile 실패 등)는 이유만 남긴다. 초기화의 reject가 호출자에게 알린다.
async function createModule(initAvoid, wasm, caller, onAbort) {
  const { moduleArg, failed } = moduleArgFor(wasm, caller);
  let avoid;
  let abortReason;
  const handleAbort = (what) => {
    if (abortReason !== undefined) return;
    abortReason = String(what);
    if (!avoid) return;
    avoid.abortReason = abortReason;
    notifyAbort(onAbort, abortReason, avoid);
  };
  moduleArg.onAbort = handleAbort;
  const init = initAvoid(moduleArg);
  const module = await (failed ? Promise.race([init, failed]) : init);
  installApi(module);
  // glue는 abort할 때 module(= moduleArg)의 onAbort를 읽는다.
  // 사용자가 덮어쓰면 abort 감지가 꺼지므로 읽기 전용으로 숨긴다.
  // moduleArg에 있던 속성이라 configurable을 명시하지 않으면 true로 남아 다시 정의할 수 있다.
  Object.defineProperty(module, "onAbort", {
    value: handleAbort,
    writable: false,
    enumerable: false,
    configurable: false,
  });
  if (abortReason !== undefined) module.abortReason = abortReason;
  avoid = module;
  return module;
}

// 초기화가 끝나기 전에 abort했는데 초기화가 resolve한 경우의 오류.
function abortedWhileLoading(caller, reason) {
  return new Error(`${caller}: the module aborted while loading: ${reason}`);
}

export const createAvoidLibFn = (initAvoid) =>
  async function createAvoidLib(options = {}) {
    if (typeof options !== "object" || options === null || Array.isArray(options)) {
      throw new TypeError("createAvoidLib: options must be an object");
    }
    const { wasm, onAbort } = options;
    if (onAbort !== undefined && typeof onAbort !== "function") {
      throw new TypeError("createAvoidLib: onAbort must be a function");
    }
    const avoid = await createModule(initAvoid, wasm, "createAvoidLib", onAbort && ((reason) => onAbort(reason)));
    if (avoid.abortReason !== undefined) throw abortedWhileLoading("createAvoidLib", avoid.abortReason);
    return avoid;
  };

export const createAvoidLibObj = (initAvoid) => {
  // 진행 중인 초기화. 그 사이의 load() 호출은 이것을 기다려, module이 하나만 만들어진다.
  let loading;
  // 진행 중이거나 load한 module의 wasm 인자.
  let currentWasm;
  // 마지막으로 abort한 module의 이유와 wasm 인자. 새 module을 load하면 이유를 지운다.
  let abortReason;
  let abortedWasm;

  const lib = {
    avoidLib: undefined,
    onAbort: undefined,

    async load(wasm = undefined) {
      if (lib.avoidLib || loading) {
        // 형식 오류는 다른 인자보다 먼저 TypeError로 알린다.
        moduleArgFor(wasm, "AvoidLib.load");
        if (wasm !== undefined && wasmKey(wasm) !== wasmKey(currentWasm)) {
          throw new Error(
            "AvoidLib.load: AvoidLib is already loaded or loading with another wasm. " +
              "Use createAvoidLib() to create a separate module with a different wasm.",
          );
        }
        await loading;
        return;
      }
      // abort 뒤 인자를 생략하면 abort한 module의 wasm을 다시 쓴다.
      currentWasm = wasm === undefined && abortReason !== undefined ? abortedWasm : wasm;
      // 실패하면 비워서 다시 시도할 수 있게 한다.
      loading = initialize(currentWasm).finally(() => {
        loading = undefined;
      });
      await loading;
    },

    getInstance() {
      if (lib.avoidLib) return lib.avoidLib;
      if (abortReason !== undefined) {
        throw new Error(`Avoid library aborted: ${abortReason}. Call AvoidLib.load() again to create a new module.`);
      }
      throw new Error("Avoid library should be initialized before using");
    },
  };

  async function initialize(wasm) {
    const avoid = await createModule(initAvoid, wasm, "AvoidLib.load", (reason, aborted) => {
      if (aborted === lib.avoidLib) markAborted(reason);
      notifyAbort(lib.onAbort, reason);
    });
    if (avoid.abortReason !== undefined) {
      // 초기화가 끝나기 전에 abort한 module은 쓰지 않는다.
      markAborted(avoid.abortReason);
      throw abortedWhileLoading("AvoidLib.load", avoid.abortReason);
    }
    abortReason = undefined;
    lib.avoidLib = avoid;
  }

  function markAborted(reason) {
    lib.avoidLib = undefined;
    abortReason = reason;
    abortedWasm = currentWasm;
  }

  return lib;
};
