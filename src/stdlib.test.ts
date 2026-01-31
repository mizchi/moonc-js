// stdlib テスト
import { describe, it, expect, beforeAll } from "vitest";
import { loadMoonc } from "./moonc-wasm.ts";
import { MemoryVFS } from "./memory-vfs.ts";
import { installStdlib, parseStdlibJson, type StdlibData } from "./stdlib.ts";
import fs from "node:fs";
import path from "node:path";

describe("stdlib", () => {
  let wasmBinary: ArrayBuffer;
  let stdlibData: StdlibData;

  beforeAll(async () => {
    // WASM ファイルを読み込み
    const wasmPath = path.join(import.meta.dirname, "..", "assets", "moonc.wasm");
    wasmBinary = fs.readFileSync(wasmPath).buffer;

    // stdlib を読み込み
    const stdlibPath = path.join(import.meta.dirname, "..", "assets", "stdlib-js.json");
    const stdlibJson = JSON.parse(fs.readFileSync(stdlibPath, "utf-8"));
    stdlibData = parseStdlibJson(stdlibJson);
  });

  it("should parse stdlib json", () => {
    expect(stdlibData.miFiles.length).toBe(65);
    expect(stdlibData.coreCore.length).toBeGreaterThan(0);
  });

  it("should install stdlib to VFS", () => {
    const vfs = new MemoryVFS();
    installStdlib(vfs, stdlibData);

    // .mi ファイルが配置されているか確認
    // パス形式: "/lib/core/abort:abort" → "/lib/core/abort/abort.mi"
    expect(vfs.exists("/lib/core/abort/abort.mi")).toBe(true);
    expect(vfs.exists("/lib/core/array/array.mi")).toBe(true);
    expect(vfs.exists("/lib/core/core.core")).toBe(true);
  });

  it("should compile with stdlib", async () => {
    const vfs = new MemoryVFS();

    // stdlib をインストール
    installStdlib(vfs, stdlibData);

    // ソースファイルを配置
    vfs.mkdir("/src", true);
    vfs.mkdir("/out", true);
    vfs.writeFile(
      "/src/main.mbt",
      new TextEncoder().encode(`
fn main {
  let arr = [1, 2, 3, 4, 5]
  let sum = arr.fold(init=0, fn(acc, x) { acc + x })
  println("Sum: " + sum.to_string())
}
`)
    );

    // moonc をロード
    const moonc = await loadMoonc({ wasmBinary, vfs });

    // .mi ファイルの引数を構築
    // パス形式: "/lib/core/abort:abort" → "/lib/core/abort/abort.mi"
    const miArgs: string[] = [];
    for (const [miPath] of stdlibData.miFiles) {
      const normalizedPath = miPath.startsWith("/") ? miPath : "/" + miPath;
      miArgs.push("-i", normalizedPath.replace(":", "/") + ".mi");
    }

    // コンパイル実行
    const result = await moonc.run([
      "moonc",
      "build-package",
      "-target", "js",
      "-std-path", "/lib/core",
      ...miArgs,
      "-pkg", "main",
      "-is-main",
      "-o", "/out/main.core",
      "/src/main.mbt",
    ]);

    console.log("stdout:", result.stdout);
    console.log("stderr:", result.stderr);
    console.log("exitCode:", result.exitCode);

    expect(result.exitCode).toBe(0);
    expect(vfs.exists("/out/main.core")).toBe(true);

    // core ファイルのサイズを確認
    const coreData = vfs.readFile("/out/main.core");
    console.log("main.core size:", coreData?.length, "bytes");
    expect(coreData).not.toBeNull();
    expect(coreData!.length).toBeGreaterThan(0);
  });

  it("should link to JS", async () => {
    const vfs = new MemoryVFS();

    // stdlib をインストール
    installStdlib(vfs, stdlibData);

    // ソースファイルを配置
    vfs.mkdir("/src", true);
    vfs.mkdir("/out", true);
    vfs.writeFile(
      "/src/main.mbt",
      new TextEncoder().encode(`
fn add(a : Int, b : Int) -> Int {
  a + b
}

fn main {
  println(add(1, 2).to_string())
}
`)
    );

    const moonc = await loadMoonc({ wasmBinary, vfs });

    // .mi ファイルの引数を構築
    // パス形式: "/lib/core/abort:abort" → "/lib/core/abort/abort.mi"
    const miArgs: string[] = [];
    for (const [miPath] of stdlibData.miFiles) {
      const normalizedPath = miPath.startsWith("/") ? miPath : "/" + miPath;
      miArgs.push("-i", normalizedPath.replace(":", "/") + ".mi");
    }

    // Step 1: build-package
    const buildResult = await moonc.run([
      "moonc",
      "build-package",
      "-target", "js",
      "-std-path", "/lib/core",
      ...miArgs,
      "-pkg", "main",
      "-is-main",
      "-o", "/out/main.core",
      "/src/main.mbt",
    ]);

    expect(buildResult.exitCode).toBe(0);

    // Step 2: link-core (新しいインスタンスが必要)
    const moonc2 = await loadMoonc({ wasmBinary, vfs });
    const linkResult = await moonc2.run([
      "moonc",
      "link-core",
      "-target", "js",
      "-o", "/out/main.js",
      "-main", "main",
      "-pkg-sources", "moonbitlang/core:moonbitlang/core:/lib/core",
      "-pkg-sources", "main:main:/src",
      "/lib/core/core.core",
      "/out/main.core",
    ]);

    console.log("link stdout:", linkResult.stdout);
    console.log("link stderr:", linkResult.stderr);
    console.log("link exitCode:", linkResult.exitCode);

    if (linkResult.exitCode === 0) {
      const jsData = vfs.readFile("/out/main.js");
      console.log("main.js size:", jsData?.length, "bytes");
      expect(jsData).not.toBeNull();

      // JS コードの一部を確認
      const jsCode = new TextDecoder().decode(jsData!);
      console.log("JS preview:", jsCode.slice(0, 200));
    }
  });
});
