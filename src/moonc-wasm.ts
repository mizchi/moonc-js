// moonc WASM ローダー
// wasm_of_ocaml が生成した WASM を読み込んで初期化

import { VFSWithFD } from "./vfs.ts";

export interface MooncInstance {
  run(args: string[]): Promise<{ exitCode: number; stdout: string; stderr: string }>;
}

export interface LoadMooncOptions {
  wasmBinary: BufferSource;
  vfs: VFSWithFD;
  env?: Record<string, string>;
}

// wasm_of_ocaml が生成した WASM の imports 型
interface WasmOfOcamlImports {
  Math: Record<string, (...args: number[]) => number>;
  bindings: Record<string, Function>;
  "wasm:js-string": Record<string, Function>;
  "wasm:text-decoder": Record<string, Function>;
  "wasm:text-encoder": Record<string, Function>;
  env: Record<string, Function>;
  OCaml: Record<string, Function>;
}

// WASM モジュールのエクスポート型
interface MooncExports {
  caml_callback: (f: unknown, argc: number, args: unknown[], mode: number) => unknown;
  caml_alloc_tm: (...args: unknown[]) => unknown;
  caml_alloc_stat: (...args: unknown[]) => unknown;
  caml_start_fiber: (f: unknown) => unknown;
  caml_handle_uncaught_exception: (e: unknown) => void;
  caml_buffer: WebAssembly.Memory;
  caml_extract_string: (len: number) => void;
  string_get: (s: unknown, i: number) => number;
  string_set: (s: unknown, i: number, c: number) => void;
  _initialize: () => Promise<void> | void;
}

export async function loadMoonc(options: LoadMooncOptions): Promise<MooncInstance> {
  const { wasmBinary, vfs } = options;
  const envVars = options.env ?? {};

  // 毎回新しいインスタンスを作成する関数を返す
  // (wasm_of_ocaml の _initialize は一度しか呼べないため)
  return {
    async run(args: string[]): Promise<{ exitCode: number; stdout: string; stderr: string }> {
      let stdout = "";
      let stderr = "";
      let exitCode = 0;

      const textDecoder = new TextDecoder("utf-8");
      const textEncoder = new TextEncoder();

      // stdout/stderr ハンドラを VFS に設定
      if ("stdout" in vfs) {
        (vfs as any).stdout = (data: Uint8Array) => {
          stdout += textDecoder.decode(data);
        };
      }
      if ("stderr" in vfs) {
        (vfs as any).stderr = (data: Uint8Array) => {
          stderr += textDecoder.decode(data);
        };
      }

      // TypedArray types for bindings
      const TA_TYPES = [
        Float32Array, Float64Array, Int8Array, Uint8Array,
        Int16Array, Uint16Array, Int32Array, Int32Array,
        Int32Array, Int32Array, Float32Array, Float64Array,
        Uint8Array, Uint16Array, Uint8ClampedArray,
      ];

      // O_* flags
      const O_FLAGS = [0, 1, 2, 8, 512, 1024, 2048];

      // caml_callback placeholder (will be set after instantiation)
      let camlCallback: MooncExports["caml_callback"] | null = null;
      let camlAllocTm: MooncExports["caml_alloc_tm"] | null = null;
      let camlAllocStat: MooncExports["caml_alloc_stat"] | null = null;
      let camlStartFiber: MooncExports["caml_start_fiber"] | null = null;
      let camlExtractString: MooncExports["caml_extract_string"] | null = null;
      let stringGet: MooncExports["string_get"] | null = null;
      let stringSet: MooncExports["string_set"] | null = null;
      let wasmMemory: Uint8Array | null = null;

      // Helper for stat conversion
      const convertStat = (s: ReturnType<typeof vfs.stat>) => {
        if (!s || !camlAllocStat) return null;
        const kind = s.isFile ? 0 : s.isDirectory ? 1 : 0;
        return camlAllocStat(0, 0, kind, s.mode, 1, 0, 0, 0, BigInt(s.size), s.mtime / 1000, s.mtime / 1000, s.mtime / 1000);
      };

      // Bindings object (w in moonc.js)
      const bindings: Record<string, Function> = {
        // JavaScript tag for exceptions
        jstag: new WebAssembly.Tag({ parameters: ["externref"], results: [] }),

        // Basic JS operations
        identity: (a: unknown) => a,
        from_bool: (a: unknown) => !!a,
        get: (a: any, b: string) => a[b],
        set: (a: any, b: string, c: unknown) => (a[b] = c),
        delete: (a: any, b: string) => delete a[b],
        instanceof: (a: unknown, b: Function) => a instanceof b,
        typeof: (a: unknown) => typeof a,
        equals: (a: unknown, b: unknown) => a == b,
        strict_equals: (a: unknown, b: unknown) => a === b,
        fun_call: (a: Function, b: unknown, c: unknown[]) => a.apply(b, c),
        meth_call: (a: any, b: string, c: unknown[]) => a[b].apply(a, c),
        new_array: (n: number) => new Array(n),
        new_obj: () => ({}),
        new: (ctor: new (...args: unknown[]) => unknown, args: unknown[]) => new ctor(...args),
        global_this: globalThis,
        iter_props: (obj: object, cb: (k: string) => void) => {
          for (const k in obj) if (Object.hasOwn(obj, k)) cb(k);
        },
        array_length: (a: unknown[]) => a.length,
        array_get: (a: unknown[], i: number) => a[i],
        array_set: (a: unknown[], i: number, v: unknown) => (a[i] = v),

        // String operations (use WASM memory)
        read_string: (len: number) => {
          if (!wasmMemory) return "";
          return textDecoder.decode(wasmMemory.subarray(0, len));
        },
        read_string_stream: (len: number, stream: boolean) => {
          if (!wasmMemory) return "";
          return textDecoder.decode(wasmMemory.subarray(0, len), { stream });
        },
        append_string: (a: string, b: string) => a + b,
        write_string: (s: string) => {
          if (!wasmMemory) return 0;
          let offset = 0;
          let remaining = s.length;
          while (remaining > 0) {
            const { read, written } = textEncoder.encodeInto(s.slice(offset), wasmMemory);
            remaining -= read!;
            if (remaining > 0) {
              // Buffer full, need more space (handled by caml_extract_string)
              camlExtractString?.(written);
              offset += read!;
            } else {
              return written;
            }
          }
          return 0;
        },

        // TypedArray operations
        ta_create: (kind: number, len: number) => new TA_TYPES[kind](len),
        ta_normalize: (a: Uint32Array) =>
          a instanceof Uint32Array ? new Int32Array(a.buffer, a.byteOffset, a.length) : a,
        ta_kind: (b: unknown) => TA_TYPES.findIndex((T) => b instanceof T),
        ta_length: (a: { length: number }) => a.length,
        ta_get_f64: (a: Float64Array, i: number) => a[i],
        ta_get_f32: (a: Float32Array, i: number) => a[i],
        ta_get_i32: (a: Int32Array, i: number) => a[i],
        ta_get_i16: (a: Int16Array, i: number) => a[i],
        ta_get_ui16: (a: Uint16Array, i: number) => a[i],
        ta_get_i8: (a: Int8Array, i: number) => a[i],
        ta_get_ui8: (a: Uint8Array, i: number) => a[i],
        ta_get16_ui8: (a: Uint8Array, i: number) => a[i] | (a[i + 1] << 8),
        ta_get32_ui8: (a: Uint8Array, i: number) =>
          a[i] | (a[i + 1] << 8) | (a[i + 2] << 16) | (a[i + 3] << 24),
        ta_set_f64: (a: Float64Array, i: number, v: number) => (a[i] = v),
        ta_set_f32: (a: Float32Array, i: number, v: number) => (a[i] = v),
        ta_set_i32: (a: Int32Array, i: number, v: number) => (a[i] = v),
        ta_set_i16: (a: Int16Array, i: number, v: number) => (a[i] = v),
        ta_set_ui16: (a: Uint16Array, i: number, v: number) => (a[i] = v),
        ta_set_i8: (a: Int8Array, i: number, v: number) => (a[i] = v),
        ta_set_ui8: (a: Uint8Array, i: number, v: number) => (a[i] = v),
        ta_set16_ui8: (a: Uint8Array, i: number, v: number) => { a[i] = v; a[i + 1] = v >> 8; },
        ta_set32_ui8: (a: Uint8Array, i: number, v: number) => {
          a[i] = v; a[i + 1] = v >> 8; a[i + 2] = v >> 16; a[i + 3] = v >> 24;
        },
        ta_fill: (a: { fill: (v: unknown) => void }, v: unknown) => a.fill(v),
        ta_blit: (src: Uint8Array, dst: { set: (v: Uint8Array) => void }) => dst.set(src),
        ta_subarray: (a: Uint8Array, start: number, end: number) => a.subarray(start, end),
        ta_set: (a: { set: (v: unknown, o: number) => void }, v: unknown, o: number) => a.set(v, o),
        ta_new: (len: number) => new Uint8Array(len),
        ta_copy: (a: Uint8Array, dst: number, src: number, end: number) => a.copyWithin(dst, src, end),
        ta_bytes: (a: { buffer: ArrayBuffer; byteOffset: number; length: number; BYTES_PER_ELEMENT: number }) =>
          new Uint8Array(a.buffer, a.byteOffset, a.length * a.BYTES_PER_ELEMENT),
        // These use WASM-exported string_get/string_set for OCaml strings
        ta_blit_from_string: (s: unknown, soff: number, dst: Uint8Array, doff: number, len: number) => {
          if (stringGet) {
            for (let i = 0; i < len; i++) dst[doff + i] = stringGet(s, soff + i);
          }
        },
        ta_blit_to_string: (src: Uint8Array, soff: number, dst: unknown, doff: number, len: number) => {
          if (stringSet) {
            for (let i = 0; i < len; i++) stringSet(dst, doff + i, src[soff + i]);
          }
        },

        // Callbacks
        wrap_callback: (f: Function) => function(this: unknown, ...a: unknown[]) {
          if (a.length === 0) a = [undefined];
          return camlCallback!(f, a.length, a, 1);
        },
        wrap_callback_args: (f: Function) => (...a: unknown[]) => camlCallback!(f, 1, [a], 0),
        wrap_callback_strict: (n: number, f: Function) => (...a: unknown[]) => {
          a.length = n;
          return camlCallback!(f, n, a, 0);
        },
        wrap_callback_unsafe: (f: Function) => (...a: unknown[]) => camlCallback!(f, a.length, a, 2),
        wrap_meth_callback: (f: Function) => function(this: unknown, ...a: unknown[]) {
          a.unshift(this);
          return camlCallback!(f, a.length, a, 1);
        },
        wrap_meth_callback_args: (f: Function) => function(this: unknown, ...a: unknown[]) {
          return camlCallback!(f, 2, [this, a], 0);
        },
        wrap_meth_callback_strict: (n: number, f: Function) => function(this: unknown, ...a: unknown[]) {
          a.length = n;
          a.unshift(this);
          return camlCallback!(f, a.length, a, 0);
        },
        wrap_meth_callback_unsafe: (f: Function) => function(this: unknown, ...a: unknown[]) {
          a.unshift(this);
          return camlCallback!(f, a.length, a, 2);
        },
        wrap_fun_arguments: (f: Function) => (...a: unknown[]) => f(a),

        // Formatting
        format_float: (prec: number, style: number, sign: boolean, value: number) => {
          let result: string;
          switch (style) {
            case 0: result = value.toExponential(prec); break;
            case 1: result = value.toFixed(prec); break;
            default: result = value.toPrecision(prec || 1);
          }
          return sign ? " " + result : result;
        },

        // Time
        gettimeofday: () => Date.now() / 1000,
        gmtime: (t: number) => {
          const d = new Date(t * 1000);
          const jan1 = new Date(Date.UTC(d.getUTCFullYear(), 0, 1)).getTime();
          const yday = Math.floor((d.getTime() - jan1) / 86400000);
          return camlAllocTm!(d.getUTCSeconds(), d.getUTCMinutes(), d.getUTCHours(),
            d.getUTCDate(), d.getUTCMonth(), d.getUTCFullYear() - 1900, d.getUTCDay(), yday, false);
        },
        localtime: (t: number) => {
          const d = new Date(t * 1000);
          const jan1 = new Date(d.getFullYear(), 0, 1).getTime();
          const yday = Math.floor((d.getTime() - jan1) / 86400000);
          return camlAllocTm!(d.getSeconds(), d.getMinutes(), d.getHours(),
            d.getDate(), d.getMonth(), d.getFullYear() - 1900, d.getDay(), yday, false);
        },
        mktime: (y: number, m: number, d: number, h: number, min: number, s: number) =>
          new Date(y, m, d, h, min, s).getTime(),
        random_seed: () => crypto.getRandomValues(new Int32Array(12)),

        // File system (VFS)
        open: (path: string, flags: number, mode: number) => {
          const f = O_FLAGS.reduce((acc, flag, i) => (flags & (1 << i) ? acc | flag : acc), 0);
          return vfs.open(path, f, mode);
        },
        close: (fd: number) => vfs.close(fd),
        write: (fd: number, buf: Uint8Array, off: number, len: number, pos: number | null) =>
          vfs.write(fd, buf, off, len, pos),
        read: (fd: number, buf: Uint8Array, off: number, len: number, pos: number | null) =>
          vfs.read(fd, buf, off, len, pos),
        file_size: (fd: number) => BigInt(vfs.fstat(fd)?.size ?? 0),
        file_exists: (path: string) => +vfs.exists(path),
        is_directory: (path: string) => +(vfs.stat(path)?.isDirectory ?? false),
        readdir: (path: string) => vfs.readdir(path),
        mkdir: (path: string, _mode: number) => vfs.mkdir(path),
        rmdir: (path: string) => vfs.rmdir(path),
        unlink: (path: string) => vfs.unlink(path),
        stat: (path: string) => convertStat(vfs.stat(path)),
        lstat: (path: string) => convertStat(vfs.stat(path)),
        fstat: (fd: number) => convertStat(vfs.fstat(fd)),
        utimes: () => {},
        truncate: (path: string, len: number) => {
          const data = vfs.readFile(path);
          if (data) vfs.writeFile(path, data.subarray(0, len));
        },
        ftruncate: (fd: number, len: number) => vfs.ftruncate(fd, len),
        rename: (from: string, to: string) => vfs.rename(from, to),

        // Process
        exit: (code: number) => { exitCode = code; throw new Error(`exit(${code})`); },
        argv: () => args,
        on_windows: () => 0,
        getenv: (key: string) => envVars[key] ?? null,
        system: () => { throw new Error("system() not supported"); },
        isatty: () => 0,
        time: () => performance.now(),
        getcwd: () => vfs.cwd(),
        chdir: (path: string) => vfs.chdir(path),

        // Channel management
        register_channel: () => {},
        unregister_channel: () => {},
        channel_list: () => [],

        // Error handling
        throw: (e: Error) => { throw e; },

        // Fiber (simplified)
        start_fiber: (f: unknown) => camlStartFiber?.(f),
        suspend_fiber: (f: Function, v: unknown) => new Promise((resolve) => f(resolve, v)),
        resume_fiber: (resolve: Function, v: unknown) => resolve(v),

        // WeakRef/Map
        weak_new: (v: object) => new WeakRef(v),
        weak_deref: (r: WeakRef<object>) => r.deref() ?? null,
        weak_map_new: () => new WeakMap(),
        map_new: () => new Map(),
        map_get: (m: Map<unknown, unknown>, k: unknown) => m.get(k) ?? null,
        map_set: (m: Map<unknown, unknown>, k: unknown, v: unknown) => m.set(k, v),
        map_delete: (m: Map<unknown, unknown>, k: unknown) => m.delete(k),

        // Debug
        log: (v: unknown) => console.log(v),
      };

      // Math imports
      const mathImports = {
        cos: Math.cos, sin: Math.sin, tan: Math.tan,
        acos: Math.acos, asin: Math.asin, atan: Math.atan,
        cosh: Math.cosh, sinh: Math.sinh, tanh: Math.tanh,
        acosh: Math.acosh, asinh: Math.asinh, atanh: Math.atanh,
        cbrt: Math.cbrt, exp: Math.exp, expm1: Math.expm1,
        log: Math.log, log1p: Math.log1p, log2: Math.log2, log10: Math.log10,
        atan2: Math.atan2, hypot: Math.hypot, pow: Math.pow,
        fmod: (a: number, b: number) => a % b,
      };

      // String builtins (wasm:js-string proposal)
      // These are used by wasm_of_ocaml for string operations
      const hashString = (seed: number, s: string) => {
        if (typeof s !== "string") {
          console.error("hash called with non-string:", typeof s, s);
          return seed;
        }
        let h = seed;
        for (let i = 0; i < s.length; i++) {
          const c = s.charCodeAt(i);
          h = Math.imul(h, 0xcc9e2d51) | 0;
          h = (h << 15) | (h >>> 17);
          h = Math.imul(h, 0x1b873593);
          h ^= c;
          h = (h << 13) | (h >>> 19);
          h = ((h + (h << 2)) | 0) + 0xe6546b64;
        }
        return h ^ s.length;
      };

      const stringBuiltins = {
        test: (a: unknown) => +(typeof a === "string"),
        compare: (a: string, b: string) => {
          if (typeof a !== "string" || typeof b !== "string") return 0;
          return a < b ? -1 : +(a > b);
        },
        hash: hashString,
        decodeStringFromUTF8Array: () => "",
        encodeStringToUTF8Array: () => 0,
        fromCharCodeArray: () => "",
      };

      // Build imports
      const imports: WasmOfOcamlImports = {
        Math: mathImports,
        bindings,
        "wasm:js-string": stringBuiltins,
        "wasm:text-decoder": stringBuiltins,
        "wasm:text-encoder": stringBuiltins,
        env: {},
        OCaml: {},
      };

      try {
        // Compile and instantiate
        const module = await WebAssembly.compile(wasmBinary);
        const instance = await WebAssembly.instantiate(module, imports as WebAssembly.Imports);
        const exports = instance.exports as unknown as MooncExports;

        // Wire up runtime functions
        camlCallback = exports.caml_callback;
        camlAllocTm = exports.caml_alloc_tm;
        camlAllocStat = exports.caml_alloc_stat;
        camlStartFiber = exports.caml_start_fiber;
        camlExtractString = exports.caml_extract_string;
        stringGet = exports.string_get;
        stringSet = exports.string_set;

        // Setup WASM memory view
        if (exports.caml_buffer) {
          const buffer = exports.caml_buffer.buffer;
          wasmMemory = new Uint8Array(buffer, 0, buffer.byteLength);
        }

        // Initialize and run
        await exports._initialize();

        return { exitCode, stdout, stderr };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (msg.startsWith("exit(")) {
          exitCode = parseInt(msg.slice(5, -1));
          return { exitCode, stdout, stderr };
        }
        stderr += msg + "\n";
        return { exitCode: 1, stdout, stderr };
      }
    },
  };
}
