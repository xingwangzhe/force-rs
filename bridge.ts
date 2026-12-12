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

function targetForHost(): string {
  const { platform, arch } = process;
  if (platform === "darwin" && (arch === "x64" || arch === "arm64")) return `darwin-${arch}`;
  if (platform === "win32" && arch === "x64") return "win32-x64-msvc";
  if (platform === "linux") {
    const musl = isMusl();
    if (arch === "x64") return musl ? "linux-x64-musl" : "linux-x64-gnu";
    if (arch === "arm64" && !musl) return "linux-arm64-gnu";
  }
  throw new Error(`@xingwangzhe/force-rs does not include a binding for ${platform}/${arch}`);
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

function loadBinding(): NativeBinding {
  const override = process.env.NAPI_RS_NATIVE_LIBRARY_PATH;
  if (override) return validateBinding(requireNative(override));
  const target = targetForHost();
  const name = `@xingwangzhe/force-rs-${target}`;
  const errors: unknown[] = [];
  try {
    return validateBinding(requireNative(`./force-rs.${target}.node`));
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

const binding = loadBinding();
export const { Simulation, createSimulation, simTick } = binding;
export const __napiBindingTarget: BindingTarget =
  binding.__napiBindingTarget === "wasm32-wasi" || binding.__napiBindingTarget === "wasm32-wasip1"
    ? binding.__napiBindingTarget
    : "native";
