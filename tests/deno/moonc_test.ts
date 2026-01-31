// Deno test for moonc WASM
// @ts-nocheck - Skip type checking for cross-platform compatibility
import { assertEquals, assertExists } from "jsr:@std/assert";
import { loadMoonc } from "../../src/moonc-wasm.ts";
import { MemoryVFS } from "../../src/memory-vfs.ts";
import { installStdlib, parseStdlibJson, getStdlibArgs } from "../../src/stdlib.ts";

const assetsDir = new URL("../../assets/", import.meta.url).pathname;

async function loadWasmBinary(): Promise<ArrayBuffer> {
  const wasmPath = `${assetsDir}moonc.wasm`;
  const data = await Deno.readFile(wasmPath);
  return data.buffer as ArrayBuffer;
}

async function loadStdlibData() {
  const stdlibPath = `${assetsDir}stdlib-js.json`;
  const json = JSON.parse(await Deno.readTextFile(stdlibPath));
  return parseStdlibJson(json);
}

Deno.test("moonc WASM - show help", async () => {
  const wasmBinary = await loadWasmBinary();
  const vfs = new MemoryVFS();
  const moonc = await loadMoonc({ wasmBinary, vfs });

  const result = await moonc.run(["moonc", "--help"]);

  assertExists(result.stdout + result.stderr);
  assertEquals((result.stdout + result.stderr).includes("moonc"), true);
});

Deno.test("moonc WASM - show version", async () => {
  const wasmBinary = await loadWasmBinary();
  const vfs = new MemoryVFS();
  const moonc = await loadMoonc({ wasmBinary, vfs });

  const result = await moonc.run(["moonc", "-v"]);

  assertExists(result.stdout);
  assertEquals(/\d+\.\d+/.test(result.stdout + result.stderr), true);
});

Deno.test("moonc WASM - compile with stdlib", async () => {
  const wasmBinary = await loadWasmBinary();
  const stdlibData = await loadStdlibData();
  const vfs = new MemoryVFS();

  // Install stdlib
  installStdlib(vfs, stdlibData);

  // Write source file
  vfs.mkdir("/src", true);
  vfs.mkdir("/out", true);
  vfs.writeFile(
    "/src/main.mbt",
    new TextEncoder().encode(`
fn main {
  let x = 1 + 2
  println(x.to_string())
}
`)
  );

  const moonc = await loadMoonc({ wasmBinary, vfs });

  // Build package
  const miArgs = getStdlibArgs(stdlibData);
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

  assertEquals(buildResult.exitCode, 0);
  assertEquals(vfs.exists("/out/main.core"), true);

  // Link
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

  assertEquals(linkResult.exitCode, 0);
  assertEquals(vfs.exists("/out/main.js"), true);

  const jsCode = new TextDecoder().decode(vfs.readFile("/out/main.js")!);
  assertEquals(jsCode.includes("function"), true);
});
