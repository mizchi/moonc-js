// ブラウザ用ヘルパー
// fetch で WASM/stdlib を読み込む

import { loadMoonc, type MooncInstance, type LoadMooncOptions } from "./moonc-wasm.ts";
import { parseStdlibJson, type StdlibData, type Target } from "./stdlib.ts";
import { MemoryVFS } from "./memory-vfs.ts";
import type { VFSWithFD } from "./vfs.ts";

export { loadMoonc, type MooncInstance, type LoadMooncOptions };
export { MemoryVFS };
export { installStdlib, getStdlibArgs, type StdlibData, type Target } from "./stdlib.ts";
export type { VFS, VFSWithFD, FileStat } from "./vfs.ts";

export interface CreateMooncOptions {
  baseUrl?: string;
  vfs?: VFSWithFD;
  env?: Record<string, string>;
}

// WASM バイナリを fetch して moonc インスタンスを作成
export async function createMoonc(options: CreateMooncOptions = {}): Promise<MooncInstance> {
  const baseUrl = options.baseUrl ?? "";
  const vfs = options.vfs ?? new MemoryVFS();

  const wasmBinary = await fetchWasmBinary(baseUrl);

  return loadMoonc({
    wasmBinary,
    vfs,
    env: options.env,
  });
}

// stdlib を fetch して読み込む
export async function fetchStdlib(target: Target, baseUrl = ""): Promise<StdlibData> {
  const response = await fetch(`${baseUrl}/stdlib-${target}.json`);
  if (!response.ok) {
    throw new Error(`Failed to fetch stdlib-${target}.json: ${response.status}`);
  }
  const json = await response.json();
  return parseStdlibJson(json);
}

// WASM バイナリを fetch
export async function fetchWasmBinary(baseUrl = ""): Promise<ArrayBuffer> {
  const response = await fetch(`${baseUrl}/moonc.wasm`);
  if (!response.ok) {
    throw new Error(`Failed to fetch moonc.wasm: ${response.status}`);
  }
  return response.arrayBuffer();
}
