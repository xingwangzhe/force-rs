import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

interface Manifest { name: string; version: string; optionalDependencies?: Record<string, string> }
interface Packed { name: string; version: string; filename: string; integrity: string; files: { path: string }[] }
interface RegistryVersion { dist?: { integrity?: string; attestations?: { url?: string } } }
const requested = process.argv[2];
assert.ok(requested && /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(requested), "Invalid release version");
const tag = requested.includes("-") ? "next" : "latest";
const root = JSON.parse(readFileSync("package.json", "utf8")) as Manifest;
assert.equal(root.version, requested);
const natives = readdirSync("npm", { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => join("npm", entry.name)).sort();
assert.equal(natives.length, 6);
const temp = mkdtempSync(join(tmpdir(), "native-trusted-publish-"));
const registry = "https://registry.npmjs.org";
async function lookup(pack: Packed): Promise<RegistryVersion | undefined> {
  const response = await fetch(`${registry}/${encodeURIComponent(pack.name)}/${pack.version}`, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (response.status === 404) return undefined;
  assert.ok(response.ok, `Registry returned ${response.status} for ${pack.name}`);
  return await response.json() as RegistryVersion;
}
function verify(pack: Packed, remote: RegistryVersion) {
  assert.equal(remote.dist?.integrity, pack.integrity, `Already published but integrity differs: ${pack.name}`);
  assert.ok(remote.dist?.attestations?.url, `No provenance attestation for ${pack.name}`);
}

try {
  const packed: Packed[] = [];
  for (const dir of [...natives, "."]) {
    const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Manifest;
    assert.equal(manifest.version, requested);
    if (dir !== ".") assert.equal(root.optionalDependencies?.[manifest.name], requested);
    const json = execFileSync("npm", ["pack", "--ignore-scripts", "--json", resolve(dir)], { cwd: temp, encoding: "utf8" });
    const [pack] = Object.values<Packed>(JSON.parse(json));
    assert.equal(pack.name, manifest.name);
    assert.equal(pack.version, requested);
    assert.equal(pack.filename, basename(pack.filename));
    assert.equal(pack.files.filter((entry) => entry.path.endsWith(".node")).length, dir === "." ? 0 : 1);
    packed.push(pack);
  }
  assert.equal(new Set(packed.map((pack) => pack.name)).size, 7);
  if (process.env.PACK_ONLY === "1") {
    console.log("Verified all seven package tarballs without publishing");
  } else {
    assert.equal(process.env.GITHUB_ACTIONS, "true", "Publishing is GitHub Actions-only");
    assert.ok(process.env.ACTIONS_ID_TOKEN_REQUEST_URL, "Trusted Publishing OIDC is not available");
    assert.ok(!process.env.NODE_AUTH_TOKEN && !process.env.NPM_TOKEN, "Use GitHub OIDC, not an npm token");
    for (const pack of packed) {
      const before = await lookup(pack);
      if (before) {
        verify(pack, before);
        continue;
      }
      const args = ["publish", join(temp, pack.filename), "--ignore-scripts", "--registry", registry, "--tag", tag, "--access", "public", "--provenance"];
      for (let attempt = 1; attempt <= 2; attempt++) {
        const result = spawnSync("npm", args, { cwd: temp, encoding: "utf8", timeout: 200_000 });
        process.stdout.write(result.stdout ?? "");
        process.stderr.write(result.stderr ?? "");
        if (result.status === 0) break;
        const alreadyPublished = await lookup(pack);
        if (alreadyPublished) {
          verify(pack, alreadyPublished);
          break;
        }
        if (attempt === 2 || !result.stderr?.includes("TLOG_CREATE_ENTRY_ERROR")) {
          throw result.error ?? new Error(`Trusted publish failed: ${pack.name}`);
        }
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 5000));
      }
    }
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
