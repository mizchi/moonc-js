// Cloudflare workerd test for moonc WASM
// Tests VFS and stdlib helpers in the Workers environment
import { describe, it, expect } from "vitest";
import { MemoryVFS } from "../../src/memory-vfs.ts";
import { base64ToUint8Array, parseStdlibJson, installStdlib, getStdlibArgs } from "../../src/stdlib.ts";

describe("moonc components in workerd", () => {
  it("should create MemoryVFS and perform file operations", () => {
    const vfs = new MemoryVFS();

    // mkdir
    vfs.mkdir("/test", true);
    vfs.mkdir("/test/sub", true);
    expect(vfs.exists("/test")).toBe(true);
    expect(vfs.exists("/test/sub")).toBe(true);

    // writeFile / readFile
    vfs.writeFile("/test/hello.txt", new TextEncoder().encode("Hello, Workers!"));
    expect(vfs.exists("/test/hello.txt")).toBe(true);
    const data = vfs.readFile("/test/hello.txt");
    expect(new TextDecoder().decode(data!)).toBe("Hello, Workers!");

    // stat
    const stat = vfs.stat("/test/hello.txt");
    expect(stat?.isFile).toBe(true);
    expect(stat?.size).toBe(15);

    // readdir
    const entries = vfs.readdir("/test");
    expect(entries).toContain("hello.txt");
    expect(entries).toContain("sub");

    // unlink
    vfs.unlink("/test/hello.txt");
    expect(vfs.exists("/test/hello.txt")).toBe(false);
  });

  it("should handle file descriptors", () => {
    const vfs = new MemoryVFS();
    vfs.mkdir("/fd-test", true);

    // open / write / read / close
    const fd = vfs.open("/fd-test/data.bin", 0o102, 0o644); // O_RDWR | O_CREAT
    expect(fd).toBeGreaterThanOrEqual(0);

    const writeData = new TextEncoder().encode("FD Test Data");
    const written = vfs.write(fd, writeData, 0, writeData.length, 0);
    expect(written).toBe(writeData.length);

    const readBuf = new Uint8Array(20);
    const bytesRead = vfs.read(fd, readBuf, 0, 20, 0);
    expect(bytesRead).toBe(writeData.length);
    expect(new TextDecoder().decode(readBuf.subarray(0, bytesRead))).toBe("FD Test Data");

    vfs.close(fd);
  });

  it("should decode base64 correctly", () => {
    const base64 = "SGVsbG8gV29ybGQh"; // "Hello World!"
    const decoded = base64ToUint8Array(base64);
    expect(new TextDecoder().decode(decoded)).toBe("Hello World!");
  });

  it("should parse stdlib JSON format", () => {
    // Minimal mock stdlib data
    const mockJson = {
      miFiles: {
        "/lib/core/test:test": "dGVzdA==", // "test" in base64
      },
      coreCore: "Y29yZQ==", // "core" in base64
    };

    const data = parseStdlibJson(mockJson);
    expect(data.miFiles.length).toBe(1);
    expect(data.miFiles[0][0]).toBe("/lib/core/test:test");
    expect(new TextDecoder().decode(data.miFiles[0][1])).toBe("test");
    expect(new TextDecoder().decode(data.coreCore)).toBe("core");
  });

  it("should install stdlib to VFS", () => {
    const vfs = new MemoryVFS();
    const mockStdlib = {
      miFiles: [
        ["/lib/core/test:test", new TextEncoder().encode("mi-data")] as [string, Uint8Array],
      ],
      coreCore: new TextEncoder().encode("core-data"),
    };

    installStdlib(vfs, mockStdlib);

    expect(vfs.exists("/lib/core/test/test.mi")).toBe(true);
    expect(vfs.exists("/lib/core/core.core")).toBe(true);

    const miData = vfs.readFile("/lib/core/test/test.mi");
    expect(new TextDecoder().decode(miData!)).toBe("mi-data");
  });

  it("should generate stdlib args", () => {
    const mockStdlib = {
      miFiles: [
        ["/lib/core/test:test", new Uint8Array()] as [string, Uint8Array],
        ["/lib/core/array:array", new Uint8Array()] as [string, Uint8Array],
      ],
      coreCore: new Uint8Array(),
    };

    const args = getStdlibArgs(mockStdlib);
    expect(args).toContain("-std-path");
    expect(args).toContain("/lib/core");
    expect(args).toContain("-i");
    expect(args).toContain("/lib/core/test/test.mi");
    expect(args).toContain("/lib/core/array/array.mi");
  });
});
