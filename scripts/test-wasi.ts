// Use a fresh process per Rayon pool: the Rust global pool is initialized once.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

const probe = process.argv[2];
if (probe) {
  const threads = createRequire(import.meta.url)("node:worker_threads") as typeof import("node:worker_threads");
  let spawned = 0;
  const TrackedWorker = class extends threads.Worker {
    constructor(...args: ConstructorParameters<typeof threads.Worker>) {
      super(...args);
      spawned++;
    }
  };
  Object.assign(threads, { Worker: TrackedWorker });
  const api = await import("../index.js");
  assert.equal(api.__napiBindingTarget, probe);
  const before = spawned;
  const n = 1024;
  const state = Float64Array.from({ length: n * 6 + 1 }, (_, i) => (i * 619 % 10007) * 0.013);
  state[n * 6] = 1;
  const links = Uint32Array.from({ length: n * 2 }, (_, i) => Math.ceil(i / 2) % n);
  const simulation = api.createSimulation(links, n);
  const result = simulation.tick(state, {
    repulsion: 300, linkDistance: 30, centerStrength: 0.01,
    theta: 0.8, velocityDecay: 0.35, alphaDecay: 0.02, algorithm: "spatial",
  });
  if (probe === "wasm32-wasi") assert.equal(spawned - before, Number(process.env.RAYON_NUM_THREADS));
  assert.equal(result.length, state.length);
  assert.ok(result.every(Number.isFinite));
  process.stdout.write(JSON.stringify(Array.from(result)));
} else {
  function run(target: string, count: number): number[] {
    return JSON.parse(execFileSync(process.execPath, ["--experimental-strip-types", process.argv[1], target], {
      env: { ...process.env, RAYON_NUM_THREADS: String(count), NAPI_RS_NATIVE_LIBRARY_PATH: "",
        NAPI_RS_FORCE_WASI: target === "native" ? "false" : "error" },
      encoding: "utf8", timeout: 30_000,
    }));
  }
  const reference = run("native", 1);
  for (const count of [1, 2, 4]) {
    const result = run("wasm32-wasi", count);
    assert.equal(result.length, reference.length);
    const maxError = Math.max(...result.map((v, i) => Math.abs(v - reference[i])));
    assert.ok(maxError < 1e-9, String(maxError));
    console.log("WASI", count, "workers: max absolute error vs native", maxError);
  }
}
