// MoonBit stdlib loader
// .mi ファイルを VFS に配置するヘルパー

import type { VFS } from "./vfs.ts";

export type Target = "js" | "wasm" | "wasm-gc";

export interface StdlibData {
  miFiles: [string, Uint8Array][];
  coreCore: Uint8Array;
}

// stdlib データを VFS に配置
export function installStdlib(vfs: VFS, stdlib: StdlibData): void {
  // .mi ファイルを配置
  // パス形式: "/lib/core/abort:abort" → "/lib/core/abort/abort.mi"
  for (const [path, data] of stdlib.miFiles) {
    const normalizedPath = path.startsWith("/") ? path : "/" + path;

    // ":" をディレクトリ区切りに変換
    // "/lib/core/abort:abort" → "/lib/core/abort/abort"
    const miPath = normalizedPath.replace(":", "/") + ".mi";

    // ディレクトリを作成
    const dir = miPath.substring(0, miPath.lastIndexOf("/"));
    if (dir) {
      vfs.mkdir(dir, true);
    }

    // .mi ファイルを書き込み
    vfs.writeFile(miPath, data);
  }

  // core.core を配置
  vfs.mkdir("/lib/core", true);
  vfs.writeFile("/lib/core/core.core", stdlib.coreCore);
}

// moonc build-package 用の引数を生成
export function getStdlibArgs(stdlib: StdlibData): string[] {
  const args: string[] = [];

  // -std-path: .mi ファイルのディレクトリ
  args.push("-std-path", "/lib/core");

  // -i: 各 .mi ファイル
  // パス形式: "/lib/core/abort:abort" → "/lib/core/abort/abort.mi"
  for (const [path] of stdlib.miFiles) {
    const normalizedPath = path.startsWith("/") ? path : "/" + path;
    args.push("-i", normalizedPath.replace(":", "/") + ".mi");
  }

  return args;
}

// Base64 デコード (ブラウザ/Workers 互換)
export function base64ToUint8Array(base64: string): Uint8Array {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

// JSON 形式の stdlib データをパース
export function parseStdlibJson(json: {
  miFiles: Record<string, string>;
  coreCore: string;
}): StdlibData {
  const miFiles: [string, Uint8Array][] = Object.entries(json.miFiles).map(
    ([path, base64]) => [path, base64ToUint8Array(base64)]
  );
  const coreCore = base64ToUint8Array(json.coreCore);
  return { miFiles, coreCore };
}
