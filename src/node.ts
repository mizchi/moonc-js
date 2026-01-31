// Node.js 用ヘルパー
// fs から WASM/stdlib を読み込む

import * as fs from "node:fs";
import * as path from "node:path";
import { loadMoonc, type MooncInstance, type LoadMooncOptions } from "./moonc-wasm.ts";
import { parseStdlibJson, type StdlibData, type Target } from "./stdlib.ts";
import { MemoryVFS } from "./memory-vfs.ts";
import type { VFSWithFD } from "./vfs.ts";

export { loadMoonc, type MooncInstance, type LoadMooncOptions };
export { MemoryVFS };
export { installStdlib, getStdlibArgs, type StdlibData, type Target } from "./stdlib.ts";
export type { VFS, VFSWithFD, FileStat } from "./vfs.ts";

// デフォルトの assets ディレクトリ
function getDefaultAssetsDir(): string {
  // ESM での __dirname 相当
  const thisFile = new URL(import.meta.url).pathname;
  return path.join(path.dirname(thisFile), "..", "assets");
}

export interface CreateMooncOptions {
  assetsDir?: string;
  vfs?: VFSWithFD;
  env?: Record<string, string>;
}

// WASM バイナリを読み込んで moonc インスタンスを作成
export async function createMoonc(options: CreateMooncOptions = {}): Promise<MooncInstance> {
  const assetsDir = options.assetsDir ?? getDefaultAssetsDir();
  const vfs = options.vfs ?? new MemoryVFS();

  const wasmPath = path.join(assetsDir, "moonc.wasm");
  const wasmBinary = fs.readFileSync(wasmPath);

  return loadMoonc({
    wasmBinary,
    vfs,
    env: options.env,
  });
}

// stdlib を読み込む
export function loadStdlib(target: Target, assetsDir?: string): StdlibData {
  const dir = assetsDir ?? getDefaultAssetsDir();
  const stdlibPath = path.join(dir, `stdlib-${target}.json`);
  const json = JSON.parse(fs.readFileSync(stdlibPath, "utf-8"));
  return parseStdlibJson(json);
}

// WASM バイナリを読み込む
export function loadWasmBinary(assetsDir?: string): Uint8Array {
  const dir = assetsDir ?? getDefaultAssetsDir();
  const wasmPath = path.join(dir, "moonc.wasm");
  return fs.readFileSync(wasmPath);
}
