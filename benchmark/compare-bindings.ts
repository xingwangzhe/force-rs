// RAYON_NUM_THREADS=4 node --experimental-strip-types benchmark/compare-bindings.ts fixture.json published.node candidate.node
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";
import { resolve } from "node:path";
import type { createSimulation, ForceOptions } from "../index.js";

type Binding = { createSimulation: typeof createSimulation };
type Fixture = { nodeCount: number; edgeCount: number; initialState: number[]; linksFlat: number[]; options: ForceOptions };
type Result = { spec: string; runs: number[]; worstRelativeRms: number; maxAbsolute: number; median: number; min: number; max: number };
const req = createRequire(import.meta.url);
const [file, ...paths] = process.argv.slice(2);
if (!file || paths.length !== 2) throw new Error("Expected <fixture.json> <old.node> <new.node>");
const fixture = JSON.parse(readFileSync(file, "utf8")) as Fixture;
const libs = paths.map((path) => req(resolve(path)) as Binding);
const control = { ...fixture.options, algorithm: "fast" };
const initial = Float64Array.from(fixture.initialState);
const links = Uint32Array.from(fixture.linksFlat);
assert.equal(initial.length, fixture.nodeCount * 6 + 1);
assert.equal(links.length, fixture.edgeCount * 2);
for (const lib of libs) lib.createSimulation(links, fixture.nodeCount).run(initial, control, 8, 0.001);

const records: Result[] = paths.map((spec) => ({
  spec, runs: [], worstRelativeRms: 0, maxAbsolute: 0, median: 0, min: 0, max: 0,
}));
const rounds = Number(process.env.FORCE_BENCH_REPS ?? 5);
let reference: Float64Array | undefined;
let ticks: number | undefined;
for (let round = 0; round < rounds; round++) {
  for (const index of round % 2 === 0 ? [0, 1] : [1, 0]) {
    const record = records[index];
    const sim = libs[index].createSimulation(links, fixture.nodeCount);
    const start = performance.now();
    const result = sim.run(initial, control, 500, 0.001);
    const elapsed = performance.now() - start;
    assert.equal(result.stoppedByTime, false);
    ticks ??= result.ticks;
    assert.equal(result.ticks, ticks);
    reference ??= new Float64Array(result.state);
    assert.equal(result.state.length, reference.length);
    let squaredError = 0, squaredReference = 0, max = 0;
    for (let i = 0; i < reference.length; i++) {
      assert.ok(Number.isFinite(result.state[i]), `Non-finite component ${i}`);
      const delta = result.state[i] - reference[i];
      squaredError += delta * delta;
      squaredReference += reference[i] * reference[i];
      max = Math.max(max, Math.abs(delta));
    }
    const relativeRms = Math.sqrt(squaredError / (squaredReference || 1));
    assert.ok(relativeRms <= 1e-8, `Layout moved (relative RMS ${relativeRms})`);
    record.worstRelativeRms = Math.max(record.worstRelativeRms, relativeRms);
    record.maxAbsolute = Math.max(record.maxAbsolute, max);
    record.runs.push(elapsed);
    console.error(JSON.stringify({ round: round + 1, index, ticks, elapsed, relativeRms, max }));
  }
}
for (const record of records) {
  const timings = [...record.runs].sort((a, b) => a - b);
  record.median = timings[Math.floor(timings.length / 2)];
  record.min = timings[0];
  record.max = timings[timings.length - 1];
}
console.log(JSON.stringify({
  nodes: fixture.nodeCount, edges: fixture.edgeCount, ticks, threads: process.env.RAYON_NUM_THREADS,
  speedup: records[0].median / records[1].median, records,
}, null, 2));
