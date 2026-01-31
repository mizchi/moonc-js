// moonc-js: MoonBit Compiler for JavaScript
// Platform-independent core module

// VFS interface (for mizchi/moonix integration)
export type { VFS, VFSWithFD, FileStat } from "./vfs.ts";
export { O_RDONLY, O_WRONLY, O_RDWR, O_APPEND, O_CREAT, O_TRUNC, O_EXCL } from "./vfs.ts";

// In-memory VFS implementation
export { MemoryVFS } from "./memory-vfs.ts";

// moonc WASM loader (platform-independent)
export { loadMoonc, type MooncInstance, type LoadMooncOptions } from "./moonc-wasm.ts";

// stdlib helpers
export {
  installStdlib,
  getStdlibArgs,
  parseStdlibJson,
  base64ToUint8Array,
  type Target,
  type StdlibData,
} from "./stdlib.ts";

// High-level compiler API
import { loadMoonc, type MooncInstance, type LoadMooncOptions } from "./moonc-wasm.ts";
import { MemoryVFS } from "./memory-vfs.ts";
import { installStdlib, getStdlibArgs, type StdlibData, type Target } from "./stdlib.ts";
import type { VFSWithFD } from "./vfs.ts";

export interface CompileOptions {
  wasmBinary: BufferSource;
  stdlib?: StdlibData;
  target?: Target;
  vfs?: VFSWithFD;
  env?: Record<string, string>;
}

export interface CompileResult {
  success: boolean;
  core?: Uint8Array;
  js?: string;
  wasm?: Uint8Array;
  stdout: string;
  stderr: string;
  exitCode: number;
}

// Convenience function to compile MoonBit source code
export async function compile(
  source: string,
  options: CompileOptions
): Promise<CompileResult> {
  const { wasmBinary, stdlib, target = "js", env } = options;
  const vfs = options.vfs ?? new MemoryVFS();

  // Install stdlib if provided
  if (stdlib) {
    installStdlib(vfs, stdlib);
  }

  // Write source file
  vfs.mkdir("/src", true);
  vfs.mkdir("/out", true);
  vfs.writeFile("/src/main.mbt", new TextEncoder().encode(source));

  // Build package
  const moonc = await loadMoonc({ wasmBinary, vfs, env });

  const buildArgs = [
    "moonc",
    "build-package",
    "-target", target,
    "-pkg", "main",
    "-is-main",
    "-error-format", "json",
    "-o", "/out/main.core",
    "/src/main.mbt",
  ];

  // Add stdlib args if available
  if (stdlib) {
    buildArgs.splice(2, 0, "-std-path", "/lib/core", ...getStdlibArgs(stdlib));
  }

  const buildResult = await moonc.run(buildArgs);

  if (buildResult.exitCode !== 0) {
    return {
      success: false,
      stdout: buildResult.stdout,
      stderr: buildResult.stderr,
      exitCode: buildResult.exitCode,
    };
  }

  const core = vfs.readFile("/out/main.core") ?? undefined;

  // Link if stdlib is available
  if (stdlib && core) {
    const moonc2 = await loadMoonc({ wasmBinary, vfs, env });
    const linkResult = await moonc2.run([
      "moonc",
      "link-core",
      "-target", target,
      "-o", target === "js" ? "/out/main.js" : "/out/main.wasm",
      "-main", "main",
      "-pkg-sources", "moonbitlang/core:moonbitlang/core:/lib/core",
      "-pkg-sources", "main:main:/src",
      "/lib/core/core.core",
      "/out/main.core",
    ]);

    if (linkResult.exitCode !== 0) {
      return {
        success: false,
        core,
        stdout: buildResult.stdout + linkResult.stdout,
        stderr: buildResult.stderr + linkResult.stderr,
        exitCode: linkResult.exitCode,
      };
    }

    const outputData = vfs.readFile(target === "js" ? "/out/main.js" : "/out/main.wasm");
    return {
      success: true,
      core,
      js: target === "js" && outputData ? new TextDecoder().decode(outputData) : undefined,
      wasm: target !== "js" ? outputData ?? undefined : undefined,
      stdout: buildResult.stdout + linkResult.stdout,
      stderr: buildResult.stderr + linkResult.stderr,
      exitCode: 0,
    };
  }

  return {
    success: true,
    core,
    stdout: buildResult.stdout,
    stderr: buildResult.stderr,
    exitCode: 0,
  };
}
