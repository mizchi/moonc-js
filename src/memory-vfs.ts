// In-Memory Virtual File System Implementation

import {
  VFS,
  VFSWithFD,
  FileStat,
  O_RDONLY,
  O_WRONLY,
  O_RDWR,
  O_APPEND,
  O_CREAT,
  O_TRUNC,
} from "./vfs.ts";

interface FileEntry {
  data: Uint8Array;
  mode: number;
  mtime: number;
}

interface OpenFile {
  path: string;
  flags: number;
  position: number;
}

export class MemoryVFS implements VFSWithFD {
  private files: Map<string, FileEntry> = new Map();
  private directories: Set<string> = new Set(["/"]);
  private currentDir: string = "/";
  private openFiles: Map<number, OpenFile> = new Map();
  private nextFd: number = 10; // 0-2 は stdin/stdout/stderr

  // stdout/stderr のハンドラ
  public stdout: (data: Uint8Array) => void = () => {};
  public stderr: (data: Uint8Array) => void = () => {};

  constructor() {
    this.directories.add("/");
  }

  // パス正規化
  resolve(...paths: string[]): string {
    let result = paths[0]?.startsWith("/") ? "" : this.currentDir;
    for (const p of paths) {
      if (p.startsWith("/")) {
        result = p;
      } else {
        result = result + "/" + p;
      }
    }
    // 正規化: // → /, ./ 削除, ../ 処理
    const parts = result.split("/").filter((p) => p && p !== ".");
    const stack: string[] = [];
    for (const part of parts) {
      if (part === "..") {
        stack.pop();
      } else {
        stack.push(part);
      }
    }
    return "/" + stack.join("/");
  }

  cwd(): string {
    return this.currentDir;
  }

  chdir(path: string): void {
    const resolved = this.resolve(path);
    if (!this.directories.has(resolved) && !this.files.has(resolved)) {
      throw new Error(`ENOENT: ${path}`);
    }
    this.currentDir = resolved;
  }

  // ファイル操作
  readFile(path: string): Uint8Array | null {
    const resolved = this.resolve(path);
    const entry = this.files.get(resolved);
    return entry?.data ?? null;
  }

  writeFile(path: string, data: Uint8Array): void {
    const resolved = this.resolve(path);
    // 親ディレクトリを作成
    const parent = resolved.substring(0, resolved.lastIndexOf("/")) || "/";
    this.mkdir(parent, true);
    this.files.set(resolved, {
      data,
      mode: 0o644,
      mtime: Date.now(),
    });
  }

  exists(path: string): boolean {
    const resolved = this.resolve(path);
    return this.files.has(resolved) || this.directories.has(resolved);
  }

  stat(path: string): FileStat | null {
    const resolved = this.resolve(path);
    const file = this.files.get(resolved);
    if (file) {
      return {
        isFile: true,
        isDirectory: false,
        size: file.data.length,
        mode: file.mode,
        mtime: file.mtime,
      };
    }
    if (this.directories.has(resolved)) {
      return {
        isFile: false,
        isDirectory: true,
        size: 0,
        mode: 0o755,
        mtime: Date.now(),
      };
    }
    return null;
  }

  // ディレクトリ操作
  readdir(path: string): string[] {
    const resolved = this.resolve(path);
    const prefix = resolved === "/" ? "/" : resolved + "/";
    const entries = new Set<string>();

    for (const p of this.files.keys()) {
      if (p.startsWith(prefix)) {
        const rest = p.slice(prefix.length);
        const name = rest.split("/")[0];
        if (name) entries.add(name);
      }
    }
    for (const p of this.directories) {
      if (p.startsWith(prefix) && p !== resolved) {
        const rest = p.slice(prefix.length);
        const name = rest.split("/")[0];
        if (name) entries.add(name);
      }
    }
    return [...entries];
  }

  mkdir(path: string, recursive: boolean = false): void {
    const resolved = this.resolve(path);
    if (recursive) {
      const parts = resolved.split("/").filter(Boolean);
      let current = "";
      for (const part of parts) {
        current += "/" + part;
        this.directories.add(current);
      }
    } else {
      this.directories.add(resolved);
    }
  }

  rmdir(path: string): void {
    const resolved = this.resolve(path);
    this.directories.delete(resolved);
  }

  unlink(path: string): void {
    const resolved = this.resolve(path);
    this.files.delete(resolved);
  }

  rename(from: string, to: string): void {
    const resolvedFrom = this.resolve(from);
    const resolvedTo = this.resolve(to);
    const entry = this.files.get(resolvedFrom);
    if (entry) {
      this.files.set(resolvedTo, entry);
      this.files.delete(resolvedFrom);
    }
  }

  // File Descriptor API
  open(path: string, flags: number, mode: number): number {
    const resolved = this.resolve(path);

    if (flags & O_CREAT) {
      if (!this.files.has(resolved)) {
        this.writeFile(path, new Uint8Array(0));
      }
    }

    if (flags & O_TRUNC) {
      const entry = this.files.get(resolved);
      if (entry) {
        entry.data = new Uint8Array(0);
      }
    }

    const fd = this.nextFd++;
    this.openFiles.set(fd, {
      path: resolved,
      flags,
      position: flags & O_APPEND ? this.files.get(resolved)?.data.length ?? 0 : 0,
    });
    return fd;
  }

  close(fd: number): void {
    this.openFiles.delete(fd);
  }

  read(
    fd: number,
    buffer: Uint8Array,
    offset: number,
    length: number,
    position: number | null
  ): number {
    const openFile = this.openFiles.get(fd);
    if (!openFile) return 0;

    const entry = this.files.get(openFile.path);
    if (!entry) return 0;

    const pos = position ?? openFile.position;
    const available = Math.min(length, entry.data.length - pos);
    if (available <= 0) return 0;

    buffer.set(entry.data.subarray(pos, pos + available), offset);

    if (position === null) {
      openFile.position += available;
    }

    return available;
  }

  write(
    fd: number,
    buffer: Uint8Array,
    offset: number,
    length: number,
    position: number | null
  ): number {
    // stdout/stderr
    if (fd === 1) {
      this.stdout(buffer.subarray(offset, offset + length));
      return length;
    }
    if (fd === 2) {
      this.stderr(buffer.subarray(offset, offset + length));
      return length;
    }

    const openFile = this.openFiles.get(fd);
    if (!openFile) return 0;

    let entry = this.files.get(openFile.path);
    if (!entry) {
      entry = { data: new Uint8Array(0), mode: 0o644, mtime: Date.now() };
      this.files.set(openFile.path, entry);
    }

    const pos = position ?? openFile.position;
    const newLength = Math.max(entry.data.length, pos + length);

    if (newLength > entry.data.length) {
      const newData = new Uint8Array(newLength);
      newData.set(entry.data);
      entry.data = newData;
    }

    entry.data.set(buffer.subarray(offset, offset + length), pos);
    entry.mtime = Date.now();

    if (position === null) {
      openFile.position += length;
    }

    return length;
  }

  fstat(fd: number): FileStat | null {
    const openFile = this.openFiles.get(fd);
    if (!openFile) return null;
    return this.stat(openFile.path);
  }

  ftruncate(fd: number, length: number): void {
    const openFile = this.openFiles.get(fd);
    if (!openFile) return;

    const entry = this.files.get(openFile.path);
    if (!entry) return;

    if (length < entry.data.length) {
      entry.data = entry.data.subarray(0, length);
    } else if (length > entry.data.length) {
      const newData = new Uint8Array(length);
      newData.set(entry.data);
      entry.data = newData;
    }
  }
}
