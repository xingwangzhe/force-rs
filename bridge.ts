import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

type BindingTarget = "native" | "wasm32-wasi" | "wasm32-wasip1";
type NativeBinding = Pick<typeof import("./index.js"), "Simulation" | "createSimulation" | "simTick"> & {
  __napiBindingTarget?: BindingTarget;
};
type Report = { header?: { glibcVersionRuntime?: string }; sharedObjects?: string[] };

const requireNative = createRequire(import.meta.url);

function isMusl(): boolean {
  try {
    const ldd = readFileSync("/usr/bin/ldd", "utf8");
    if (ldd.includes("musl")) return true;
    if (/glibc|GNU libc/i.test(ldd)) return false;
  } catch {
    // Minimal containers can omit ldd; the Node report carries libc metadata.
  }
  try {
    const report = process.report?.getReport() as Report | undefined;
    if (report?.header?.glibcVersionRuntime) return false;
    return report?.sharedObjects?.some((item) => /(?:libc\.musl|ld-musl)/.test(item)) ?? false;
  } catch {
    return false;
  }
}

function targetForHost(): string | undefined {
  const { platform, arch } = process;
  if (platform === "darwin" && (arch === "x64" || arch === "arm64")) return `darwin-${arch}`;
  if (platform === "win32" && ["x64", "arm64", "ia32"].includes(arch)) return `win32-${arch}-msvc`;
  if (platform === "android" && arch === "arm64") return "android-arm64";
  if (platform === "android" && arch === "arm") return "android-arm-eabi";
  if (platform === "freebsd" && arch === "x64") return "freebsd-x64";
  if (platform === "linux") {
    const musl = isMusl();
    if (arch === "x64") return musl ? "linux-x64-musl" : "linux-x64-gnu";
    if (arch === "arm64") return musl ? "linux-arm64-musl" : "linux-arm64-gnu";
    if (arch === "arm" && !musl) return "linux-arm-gnueabihf";
  }
  return undefined;
}

function validateBinding(value: unknown): NativeBinding {
  const candidate = value as Partial<NativeBinding> | null;
  if (
    !candidate ||
    typeof candidate.Simulation !== "function" ||
    typeof candidate.createSimulation !== "function" ||
    typeof candidate.simTick !== "function"
  ) {
    throw new TypeError("@xingwangzhe/force-rs received an incompatible binding");
  }
  return candidate as NativeBinding;
}

function loadTarget(target: string): NativeBinding {
  const local = target === "wasm32-wasi" ? "./force-rs.wasi.cjs" : `./force-rs.${target}.node`;
  const name = `@xingwangzhe/force-rs-${target}`;
  const errors: unknown[] = [];
  try {
    return validateBinding(requireNative(local));
  } catch (error) {
    errors.push(error);
  }
  try {
    const check = process.env.NAPI_RS_ENFORCE_VERSION_CHECK;
    if (check && check !== "0") {
      const rootVersion = (requireNative("./package.json") as { version: string }).version;
      const platformVersion = (requireNative(`${name}/package.json`) as { version: string }).version;
      if (rootVersion !== platformVersion) throw new Error(`${name}: expected ${rootVersion}, found ${platformVersion}`);
    }
    return validateBinding(requireNative(name));
  } catch (error) {
    errors.push(error);
    throw new AggregateError(errors, `Cannot load ${name}. Install optional dependencies for this platform.`);
  }
}

function loadBinding(): NativeBinding {
  const override = process.env.NAPI_RS_NATIVE_LIBRARY_PATH;
  if (override) return validateBinding(requireNative(override));
  const force = process.env.NAPI_RS_FORCE_WASI;
  const flavor = process.env.NAPI_RS_WASI_FLAVOR;
  const wasi = "wasm32-wasi";
  if (flavor && flavor !== wasi) throw new Error(`Unsupported WASI flavor: ${flavor}`);
  if (force === "error" || flavor) return loadTarget(wasi);
  const native = targetForHost();
  if (!native) return loadTarget(wasi);
  const errors: unknown[] = [];
  for (const target of force === "true" ? [wasi, native] : [native, wasi]) {
    try {
      return loadTarget(target);
    } catch (error) {
      errors.push(error);
    }
  }
  throw new AggregateError(errors, `Cannot load force-rs for ${native} or WASI`);
}

const binding = loadBinding();
export const { Simulation, createSimulation, simTick } = binding;
export const __napiBindingTarget: BindingTarget =
  binding.__napiBindingTarget === "wasm32-wasi" || binding.__napiBindingTarget === "wasm32-wasip1"
    ? binding.__napiBindingTarget
    : "native";
