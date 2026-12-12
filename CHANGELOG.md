# Changelog

## 0.3.5

- Expand coverage to the 14 napi-rs template targets, keeping PGO selection on the original six hosts.
- Add the threaded WASI runtime, browser entry, native/WASI parity tests and packed-package checks before OIDC publication.

## 0.3.4

- Use Rust edition 2024 and a TypeScript 7 bridge compiled into Node-compatible ESM by Bun. Native builds no longer overwrite the bridge.

## 0.3.3

- Group large multi-threaded Barnes–Hut queries in leaf preorder without changing the tree, force law or public node order.
- Exercise large spatial workloads in PGO; compare real graph convergence and complete state against the previous published binding.
- Update N-API Rust and JavaScript tooling; keep the ESM .js entry and cross-platform native addons.

## 0.3.2 — 2026-11-18

- Split native bindings into platform-specific scoped npm packages; the root package now ships the matching platform dependency only.
- Publish platform packages before the root package through the release workflow.

## 0.3.1 — 2026-11-18

- Upgrade napi-rs and compatible transitive Rust dependencies.
- Verify native force simulation tests and lint locally.
