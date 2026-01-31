// Cloudflare Workers エントリポイント

import { MemoryVFS } from "./memory-vfs.ts";
import { loadMoonc, type MooncInstance } from "./moonc-wasm.ts";

// WASM バイナリは wrangler.toml で設定
// @ts-ignore
import mooncWasmModule from "../assets/moonc.wasm";

export interface Env {
  // Cloudflare bindings
}

interface CompileRequest {
  source: string;
  target?: "js" | "wasm" | "wasm-gc";
  filename?: string;
}

interface CompileResponse {
  success: boolean;
  output?: string;
  stdout?: string;
  stderr?: string;
  exitCode?: number;
  error?: string;
}

// WASM バイナリをキャッシュ
let wasmBinaryPromise: Promise<ArrayBuffer> | null = null;

async function getWasmBinary(): Promise<ArrayBuffer> {
  if (!wasmBinaryPromise) {
    wasmBinaryPromise = (async () => {
      // Cloudflare Workers では WebAssembly.Module として渡される
      if (mooncWasmModule instanceof WebAssembly.Module) {
        // Module から binary を取得する方法がないので、
        // wrangler.toml で [wasm_modules] を使う代わりに
        // assets から fetch する
        throw new Error("Use fetch to load WASM in workers");
      }
      // Node.js/テスト環境では ArrayBuffer として渡される
      return mooncWasmModule as ArrayBuffer;
    })();
  }
  return wasmBinaryPromise;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // CORS
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    // Health check
    if (url.pathname === "/health") {
      return new Response(JSON.stringify({ status: "ok" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Version endpoint
    if (url.pathname === "/version") {
      try {
        const vfs = new MemoryVFS();
        const wasmBinary = await getWasmBinary();
        const moonc = await loadMoonc({ wasmBinary, vfs });
        const result = await moonc.run(["moonc", "-v"]);

        return new Response(
          JSON.stringify({
            success: true,
            version: result.stdout.trim(),
          }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      } catch (e) {
        return new Response(
          JSON.stringify({ success: false, error: String(e) }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    // Compile endpoint
    if (url.pathname === "/compile" && request.method === "POST") {
      try {
        const body = (await request.json()) as CompileRequest;
        const { source, target = "js", filename = "main.mbt" } = body;

        if (!source) {
          return new Response(
            JSON.stringify({ success: false, error: "source is required" } as CompileResponse),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        // VFS を作成してソースを配置
        const vfs = new MemoryVFS();
        vfs.mkdir("/src", true);
        vfs.mkdir("/out", true);
        vfs.writeFile(`/src/${filename}`, new TextEncoder().encode(source));

        // moonc をロード
        const wasmBinary = await getWasmBinary();
        const moonc = await loadMoonc({ wasmBinary, vfs });

        // コンパイル実行
        const result = await moonc.run([
          "moonc",
          "build-package",
          "-target", target,
          "-pkg", "main",
          "-is-main",
          "-error-format", "json",
          "-o", "/out/main.core",
          `/src/${filename}`,
        ]);

        // 出力を読み取り
        const outputData = vfs.readFile("/out/main.core");
        const output = outputData ? new TextDecoder().decode(outputData) : undefined;

        return new Response(
          JSON.stringify({
            success: result.exitCode === 0,
            output,
            stdout: result.stdout,
            stderr: result.stderr,
            exitCode: result.exitCode,
          } as CompileResponse),
          {
            status: result.exitCode === 0 ? 200 : 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          }
        );
      } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        return new Response(
          JSON.stringify({ success: false, error } as CompileResponse),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    // 404
    return new Response("Not Found", { status: 404, headers: corsHeaders });
  },
};
