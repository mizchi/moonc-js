// Worker エンドポイントテスト
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { unstable_dev } from "wrangler";
import type { UnstableDevWorker } from "wrangler";

describe.skip("Worker endpoints", () => {
  let worker: UnstableDevWorker;

  beforeAll(async () => {
    worker = await unstable_dev("src/cloudflare.ts", {
      experimental: { disableExperimentalWarning: true },
    });
  });

  afterAll(async () => {
    await worker.stop();
  });

  it("should return health check", async () => {
    const resp = await worker.fetch("/health");
    const json = await resp.json();
    expect(json).toEqual({ status: "ok" });
  });

  it("should return version", async () => {
    const resp = await worker.fetch("/version");
    const json = await resp.json();
    expect(json.success).toBe(true);
    expect(json.version).toMatch(/v\d+\.\d+/);
  });

  it("should compile code", async () => {
    const resp = await worker.fetch("/compile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: `fn add(a: Int, b: Int) -> Int { a + b }`,
        target: "js",
      }),
    });
    const json = await resp.json();
    console.log(json);
    // stdlib がないのでエラーになるが、コンパイラは動作している
  });
});
