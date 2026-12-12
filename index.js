// Generated from bridge.ts by Bun. Do not edit.

// bridge.ts
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
var requireNative = createRequire(import.meta.url);
function isMusl() {
  try {
    const ldd = readFileSync("/usr/bin/ldd", "utf8");
    if (ldd.includes("musl"))
      return true;
    if (/glibc|GNU libc/i.test(ldd))
      return false;
  } catch {}
  try {
    const report = process.report?.getReport();
    if (report?.header?.glibcVersionRuntime)
      return false;
    return report?.sharedObjects?.some((item) => /(?:libc\.musl|ld-musl)/.test(item)) ?? false;
  } catch {
    return false;
  }
}
function targetForHost() {
  const { platform, arch } = process;
  if (platform === "darwin" && (arch === "x64" || arch === "arm64"))
    return `darwin-${arch}`;
  if (platform === "win32" && arch === "x64")
    return "win32-x64-msvc";
  if (platform === "linux") {
    const musl = isMusl();
    if (arch === "x64")
      return musl ? "linux-x64-musl" : "linux-x64-gnu";
    if (arch === "arm64" && !musl)
      return "linux-arm64-gnu";
  }
  throw new Error(`@xingwangzhe/force-rs does not include a binding for ${platform}/${arch}`);
}
function validateBinding(value) {
  const candidate = value;
  if (!candidate || typeof candidate.Simulation !== "function" || typeof candidate.createSimulation !== "function" || typeof candidate.simTick !== "function") {
    throw new TypeError("@xingwangzhe/force-rs received an incompatible binding");
  }
  return candidate;
}
function loadBinding() {
  const override = process.env.NAPI_RS_NATIVE_LIBRARY_PATH;
  if (override)
    return validateBinding(requireNative(override));
  const target = targetForHost();
  const name = `@xingwangzhe/force-rs-${target}`;
  const errors = [];
  try {
    return validateBinding(requireNative(`./force-rs.${target}.node`));
  } catch (error) {
    errors.push(error);
  }
  try {
    const check = process.env.NAPI_RS_ENFORCE_VERSION_CHECK;
    if (check && check !== "0") {
      const rootVersion = requireNative("./package.json").version;
      const platformVersion = requireNative(`${name}/package.json`).version;
      if (rootVersion !== platformVersion)
        throw new Error(`${name}: expected ${rootVersion}, found ${platformVersion}`);
    }
    return validateBinding(requireNative(name));
  } catch (error) {
    errors.push(error);
    throw new AggregateError(errors, `Cannot load ${name}. Install optional dependencies for this platform.`);
  }
}
var binding = loadBinding();
var { Simulation, createSimulation, simTick } = binding;
var __napiBindingTarget = binding.__napiBindingTarget === "wasm32-wasi" || binding.__napiBindingTarget === "wasm32-wasip1" ? binding.__napiBindingTarget : "native";
export {
  Simulation,
  __napiBindingTarget,
  createSimulation,
  simTick
};
