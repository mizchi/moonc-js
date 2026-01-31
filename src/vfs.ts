// Virtual File System Interface
// 後で mizchi/moonix と繋げられるように trait として定義

export interface FileStat {
  isFile: boolean;
  isDirectory: boolean;
  size: number;
  mode: number;
  mtime: number;
}

export interface VFS {
  // 基本操作
  readFile(path: string): Uint8Array | null;
  writeFile(path: string, data: Uint8Array): void;
  exists(path: string): boolean;
  stat(path: string): FileStat | null;

  // ディレクトリ操作
  readdir(path: string): string[];
  mkdir(path: string, recursive?: boolean): void;
  rmdir(path: string): void;

  // ファイル操作
  unlink(path: string): void;
  rename(from: string, to: string): void;

  // パス操作
  cwd(): string;
  chdir(path: string): void;
  resolve(...paths: string[]): string;
}

// File Descriptor ベースの API (moonc が使用)
export interface VFSWithFD extends VFS {
  open(path: string, flags: number, mode: number): number;
  close(fd: number): void;
  read(fd: number, buffer: Uint8Array, offset: number, length: number, position: number | null): number;
  write(fd: number, buffer: Uint8Array, offset: number, length: number, position: number | null): number;
  fstat(fd: number): FileStat | null;
  ftruncate(fd: number, length: number): void;
}

// O_* flags (POSIX 互換)
export const O_RDONLY = 0;
export const O_WRONLY = 1;
export const O_RDWR = 2;
export const O_APPEND = 8;
export const O_CREAT = 512;
export const O_TRUNC = 1024;
export const O_EXCL = 2048;
