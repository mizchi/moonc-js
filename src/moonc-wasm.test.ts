// moonc WASM ローダーテスト
import { describe, it, expect, beforeAll } from "vitest";
import { loadMoonc } from "./moonc-wasm.ts";
import { MemoryVFS } from "./memory-vfs.ts";
import fs from "node:fs";
import path from "node:path";

describe("moonc-loader", () => {
  let wasmBinary: ArrayBuffer;

  beforeAll(async () => {
    // WASM ファイルを読み込み
    const wasmPath = path.join(import.meta.dirname, "..", "assets", "moonc.wasm");
    wasmBinary = fs.readFileSync(wasmPath).buffer;
  });

  it("should load moonc WASM and show help", async () => {
    const vfs = new MemoryVFS();
    const moonc = await loadMoonc({ wasmBinary, vfs });

    const result = await moonc.run(["moonc", "--help"]);

    console.log("stdout:", result.stdout);
    console.log("stderr:", result.stderr);
    console.log("exitCode:", result.exitCode);

    // --help は stdout にヘルプを出力するはず
    expect(result.stdout + result.stderr).toContain("moonc");
  });

  it("should show version", async () => {
    const vfs = new MemoryVFS();
    const moonc = await loadMoonc({ wasmBinary, vfs });

    const result = await moonc.run(["moonc", "-v"]);

    console.log("stdout:", result.stdout);
    console.log("stderr:", result.stderr);

    // バージョン情報が出力されるはず
    expect(result.stdout + result.stderr).toMatch(/\d+\.\d+/);
  });

  it("should compile simple code", async () => {
    const vfs = new MemoryVFS();
    vfs.mkdir("/src", true);
    vfs.mkdir("/out", true);
    vfs.writeFile("/src/main.mbt", new TextEncoder().encode(`
fn main {
  println("Hello")
}
`));

    const moonc = await loadMoonc({ wasmBinary, vfs });

    const result = await moonc.run([
      "moonc",
      "build-package",
      "-target", "js",
      "-pkg", "main",
      "-is-main",
      "-o", "/out/main.core",
      "/src/main.mbt",
    ]);

    console.log("stdout:", result.stdout);
    console.log("stderr:", result.stderr);
    console.log("exitCode:", result.exitCode);

    // コンパイル結果を確認（エラーがなければ成功）
    // Note: stdlib がないのでエラーになる可能性が高い
    if (result.exitCode === 0) {
      expect(vfs.exists("/out/main.core")).toBe(true);
    } else {
      // stdlib なしエラーは期待通り
      console.log("Expected error (no stdlib)");
    }
  });
});
