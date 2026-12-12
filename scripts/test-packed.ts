// Run on Linux x64 GNU after napi artifacts, outside the source tree.
// npm pack --ignore-scripts deliberately avoids the publishing lifecycle.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cwd = mkdtempSync(join(tmpdir(), "force-consumer-"));
try {
  writeFileSync(join(cwd, "package.json"), '{"type":"module"}');
  for (const dir of ["npm/wasm32-wasi", ".", "npm/linux-x64-gnu"]) {
    const json = execFileSync("npm", ["pack", "--silent", "--json", "--ignore-scripts", resolve(dir)], { cwd, encoding: "utf8" });
    // npm 11 returns an array; npm 12 keys reports by package name.
    const [pack] = Object.values<{name: string; filename: string; files: {path: string}[]}>(JSON.parse(json));
    if (dir === "npm/wasm32-wasi") {
      writeFileSync(join(cwd, "package.json"), JSON.stringify({ type: "module", optionalDependencies: { [pack.name]: "file:./" + pack.filename } }));
      execFileSync("npm", ["install", "--cpu=wasm32", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd, stdio: "inherit" });
      continue;
    }
    const dest = join(cwd, "node_modules", pack.name);
    mkdirSync(dest, { recursive: true });
    execFileSync("tar", ["-xzf", pack.filename, "--strip-components=1", "-C", dest], { cwd });
    const binaries = pack.files.filter((file: { path: string }) => file.path.endsWith(".node"));
    assert.equal(binaries.length, dir === "." ? 0 : 1);
  }
  writeFileSync(join(cwd, "smoke.ts"), `
    import assert from "node:assert/strict";
    import * as api from "@xingwangzhe/force-rs";
    assert.equal(api.__napiBindingTarget, process.argv[2]);
    assert.deepEqual(Object.keys(api).sort(), ["Simulation", "__napiBindingTarget", "createSimulation", "simTick"].sort());
    const graph = api.createSimulation(new Uint32Array(), 0);
    const options = { repulsion: 30000, linkDistance: 500, centerStrength: 0.015, theta: 0.8, velocityDecay: 0.1, alphaDecay: 0.02 };
    assert.equal(graph.tick(new Float64Array([1]), options)[0], 0.98);
  `);
  for (const [runtime, target] of [["node", "native"], ["bun", "native"], ["node", "wasm32-wasi"]]) {
    execFileSync(runtime, runtime === "node" ? ["--experimental-strip-types", "smoke.ts", target] : ["smoke.ts", target], {
      cwd, stdio: "inherit",
      env: { ...process.env, NAPI_RS_FORCE_WASI: target === "native" ? "false" : "error", NAPI_RS_NATIVE_LIBRARY_PATH: "", NAPI_RS_ENFORCE_VERSION_CHECK: "1" },
    });
    console.log(runtime + " " + target + " split-package ESM smoke passed");
  }
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
