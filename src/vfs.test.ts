// VFS テスト
import { describe, it, expect, beforeEach } from "vitest";
import { MemoryVFS } from "./memory-vfs.ts";

describe("MemoryVFS", () => {
  let vfs: MemoryVFS;

  beforeEach(() => {
    vfs = new MemoryVFS();
  });

  describe("basic operations", () => {
    it("should write and read files", () => {
      const data = new TextEncoder().encode("hello world");
      vfs.writeFile("/test.txt", data);

      const result = vfs.readFile("/test.txt");
      expect(result).toEqual(data);
    });

    it("should check file existence", () => {
      expect(vfs.exists("/test.txt")).toBe(false);
      vfs.writeFile("/test.txt", new Uint8Array(0));
      expect(vfs.exists("/test.txt")).toBe(true);
    });

    it("should get file stats", () => {
      const data = new TextEncoder().encode("hello");
      vfs.writeFile("/test.txt", data);

      const stat = vfs.stat("/test.txt");
      expect(stat?.isFile).toBe(true);
      expect(stat?.isDirectory).toBe(false);
      expect(stat?.size).toBe(5);
    });
  });

  describe("directory operations", () => {
    it("should create directories", () => {
      vfs.mkdir("/a/b/c", true);
      expect(vfs.exists("/a")).toBe(true);
      expect(vfs.exists("/a/b")).toBe(true);
      expect(vfs.exists("/a/b/c")).toBe(true);
    });

    it("should list directory contents", () => {
      vfs.writeFile("/dir/a.txt", new Uint8Array(0));
      vfs.writeFile("/dir/b.txt", new Uint8Array(0));
      vfs.mkdir("/dir/subdir", true);

      const entries = vfs.readdir("/dir");
      expect(entries.sort()).toEqual(["a.txt", "b.txt", "subdir"]);
    });
  });

  describe("path resolution", () => {
    it("should resolve absolute paths", () => {
      expect(vfs.resolve("/a/b/c")).toBe("/a/b/c");
    });

    it("should resolve relative paths", () => {
      vfs.mkdir("/home/user", true);
      vfs.chdir("/home/user");
      expect(vfs.resolve("file.txt")).toBe("/home/user/file.txt");
    });

    it("should handle .. in paths", () => {
      expect(vfs.resolve("/a/b/../c")).toBe("/a/c");
    });

    it("should handle . in paths", () => {
      expect(vfs.resolve("/a/./b/./c")).toBe("/a/b/c");
    });
  });

  describe("file descriptor operations", () => {
    it("should open and close files", () => {
      vfs.writeFile("/test.txt", new Uint8Array([1, 2, 3]));
      const fd = vfs.open("/test.txt", 0, 0o644);
      expect(fd).toBeGreaterThan(0);
      vfs.close(fd);
    });

    it("should read via fd", () => {
      vfs.writeFile("/test.txt", new Uint8Array([1, 2, 3, 4, 5]));
      const fd = vfs.open("/test.txt", 0, 0o644);

      const buf = new Uint8Array(3);
      const read = vfs.read(fd, buf, 0, 3, 0);

      expect(read).toBe(3);
      expect(buf).toEqual(new Uint8Array([1, 2, 3]));

      vfs.close(fd);
    });

    it("should write via fd", () => {
      const fd = vfs.open("/new.txt", 512 | 1, 0o644); // O_CREAT | O_WRONLY
      const data = new Uint8Array([10, 20, 30]);
      vfs.write(fd, data, 0, 3, 0);
      vfs.close(fd);

      const result = vfs.readFile("/new.txt");
      expect(result).toEqual(new Uint8Array([10, 20, 30]));
    });
  });

  describe("stdout/stderr", () => {
    it("should capture stdout", () => {
      let output = "";
      vfs.stdout = (data) => {
        output += new TextDecoder().decode(data);
      };

      const data = new TextEncoder().encode("hello stdout");
      vfs.write(1, data, 0, data.length, null);

      expect(output).toBe("hello stdout");
    });
  });
});
