// High-level compile API test
import { describe, it, expect, beforeAll } from "vitest";
import { compile, parseStdlibJson, type StdlibData } from "./mod.ts";
import fs from "node:fs";
import path from "node:path";

describe("compile API", () => {
  let wasmBinary: ArrayBuffer;
  let stdlibData: StdlibData;

  beforeAll(async () => {
    const wasmPath = path.join(import.meta.dirname, "..", "assets", "moonc.wasm");
    wasmBinary = fs.readFileSync(wasmPath).buffer;

    const stdlibPath = path.join(import.meta.dirname, "..", "assets", "stdlib-js.json");
    const stdlibJson = JSON.parse(fs.readFileSync(stdlibPath, "utf-8"));
    stdlibData = parseStdlibJson(stdlibJson);
  });

  it("should compile simple main function", async () => {
    const result = await compile(
      `fn main { () }`,
      { wasmBinary, stdlib: stdlibData }
    );

    expect(result.success).toBe(true);
    expect(result.core).toBeDefined();
    expect(result.js).toBeDefined();
  });

  it("should compile with stdlib and produce JS", async () => {
    const result = await compile(
      `
fn main {
  let x = 1 + 2
  println(x.to_string())
}
`,
      { wasmBinary, stdlib: stdlibData, target: "js" }
    );

    expect(result.success).toBe(true);
    expect(result.core).toBeDefined();
    expect(result.js).toBeDefined();
    expect(result.js).toContain("function");
  });

  it("should return error for invalid code", async () => {
    const result = await compile(
      `fn main { undefined_function() }`,
      { wasmBinary, stdlib: stdlibData }
    );

    expect(result.success).toBe(false);
    expect(result.stderr).toContain("unbound");
  });
});
