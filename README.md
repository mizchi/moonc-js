# moonc-js

MoonBit compiler and parser for JavaScript/TypeScript/MoonBit.

## 概要

moonc-js は MoonBit のコンパイラとパーサーを JavaScript 環境で使えるようにしたライブラリです。

- **Compiler**: MoonBit ソースを JS/WASM/WASM-GC にコンパイル
- **Parser**: moonbitlang/parser を使った AST 解析
- **LSP**: シンボル、ホバー、補完などの言語サービス機能
- **FileSystem**: moonix 互換のプラガブルな fs アダプタ
- **MoonBit Package**: MoonBit (JS backend) から FFI 経由で使用可能

## セットアップ

```bash
# 依存関係のインストールとビルド
just setup
just build
```

---

## TypeScript/JavaScript から使う

### 基本的な使い方

```typescript
import {
  compile,
  parse,
  compileAndRun,
  MoonBitLanguageService,
} from "moonc-js";

// === コンパイル ===

// MoonBit → JavaScript
const result = compile(`fn main { println("Hello!") }`, "js");
if (result.success) {
  console.log(result.js);
}

// MoonBit → WASM
const wasmResult = compile(`fn main { println("Hello!") }`, "wasm");
if (wasmResult.success) {
  console.log("WASM size:", wasmResult.size);
}

// コンパイル & 実行
const output = await compileAndRun(`fn main { println("Hello!") }`);
console.log(output.output); // "Hello!\n"

// === パース ===

// AST を取得
const { ast, errors } = parse(`fn foo() -> Int { 1 }`);
console.log(ast);

// === Language Service ===

const lsp = new MoonBitLanguageService();
lsp.openDocument("main.mbt", `fn main { println("Hello") }`);

const symbols = lsp.getSymbols("main.mbt");
const completions = lsp.getCompletions("main.mbt", { line: 0, character: 10 });
```

### プロジェクトのコンパイル

複数ファイルのプロジェクトをコンパイルする場合:

```typescript
import { createMemFs, compileFromFs, compileInMemory } from "moonc-js";

// 方法1: インメモリ fs を使う
const fs = createMemFs({
  "/project/moon.mod.json": JSON.stringify({ name: "myproject", source: "src" }),
  "/project/src/moon.pkg.json": JSON.stringify({ "is-main": true }),
  "/project/src/main.mbt": 'fn main { println("Hello") }',
});
const result = compileFromFs(fs, "/project", "js");

// 方法2: compileInMemory (シンプルなケース用)
const result2 = compileInMemory({
  "main.mbt": 'fn main { println("Hello") }',
});
```

### FileSystem アダプタ

moonc-js はプラガブルな fs 抽象化を提供します:

```typescript
import { MemFs, installGlobalFs, FileSystemBackend } from "moonc-js";

// インメモリ fs
const fs = new MemFs();
fs.writeString("/hello.txt", "Hello, World!");
const content = fs.readString("/hello.txt");

// グローバルにインストール (MoonBit extern 用)
installGlobalFs(fs);
// → globalThis.__moonc_fs__ から利用可能

// カスタム fs バックエンドの実装
class MyFs implements FileSystemBackend {
  readFile(path: string): Uint8Array { /* ... */ }
  writeFile(path: string, data: Uint8Array): void { /* ... */ }
  // ... その他のメソッド
}
```

### moonix との連携

[moonix](https://github.com/mizchi/moonix) (MoonBit の fs 実装) と連携:

```typescript
import { MoonixFsAdapter, compileFromFs } from "moonc-js";
import * as moonixFs from "./moonix-fs.js"; // moonix を JS にコンパイルしたもの

// moonix の MemFs をアダプタでラップ
const fs = MoonixFsAdapter.create(moonixFs);

// moonc-js で使用
const result = compileFromFs(fs, "/project", "js");
```

---

## MoonBit (JS backend) から使う

moonc-js は MoonBit パッケージとしても使用できます。

### セットアップ

`moon.mod.json` に依存を追加:

```json
{
  "deps": {
    "mizchi/moonc-js": "0.0.1"
  }
}
```

### MoonBit コード側

```moonbit
///| main.mbt

fn main {
  // moonc-js がロードされているか確認
  if not(@compiler.is_moonc_js_loaded()) {
    println("Error: moonc-js not loaded")
    return
  }

  // コンパイル (結果は JSON 文字列)
  let result = @compiler.compile(
    "fn main { println(\"Hello\") }",
    @compiler.Js
  )
  println(result)

  // パース
  let ast = @parser.parse_ast("fn foo() -> Int { 1 }")
  println(ast)

  // パースエラーの確認
  let has_errors = @parser.has_parse_errors("fn main {")
  println("Has errors: \{has_errors}")

  // ファイルシステム操作
  if @fs.is_fs_installed() {
    @fs.write_string("/test.txt", "Hello")
    let content = @fs.read_string("/test.txt")
    println(content)
  }
}
```

### JavaScript 側のセットアップ

MoonBit コードを実行する前に、moonc-js をグローバルに登録:

```javascript
// moonc-js をロード
import * as mooncJs from "moonc-js";
globalThis.__moonc_js__ = mooncJs;

// ファイルシステムをインストール (オプション)
import { MemFs, installGlobalFs } from "moonc-js";
const fs = new MemFs();
installGlobalFs(fs);

// MoonBit コードを実行
import "./your-moonbit-output.js";
```

### 利用可能なパッケージ

| パッケージ | 説明 |
|-----------|------|
| `@compiler` | コンパイル機能 (`compile`, `gen_test_info`) |
| `@parser` | パース機能 (`parse`, `parse_ast`, `has_parse_errors`) |
| `@fs` | ファイルシステム (`read_string`, `write_string`, etc.) |

---

## API リファレンス

### Compiler

| 関数 | 説明 |
|------|------|
| `compile(source, target?)` | MoonBit を JS/WASM にコンパイル |
| `compileAndRun(source, target?)` | コンパイルして実行 |
| `buildPackage(options)` | 低レベルパッケージコンパイル |
| `linkCore(options)` | core ファイルをリンク |
| `genTestInfo(files)` | テスト情報を抽出 |

### Parser

| 関数 | 説明 |
|------|------|
| `parse(source)` | AST とエラーを取得 |
| `parseAST(source)` | AST のみ取得 |
| `hasParseErrors(source)` | パースエラーの有無を確認 |
| `extractFunctions(ast)` | 関数定義を抽出 |
| `extractTypes(ast)` | 型定義を抽出 |
| `extractTests(ast)` | テスト定義を抽出 |

### Language Service

| メソッド | 説明 |
|---------|------|
| `openDocument(uri, content)` | ドキュメントを開く |
| `updateDocument(uri, content)` | ドキュメントを更新 |
| `getSymbols(uri)` | シンボル一覧を取得 |
| `getHover(uri, position)` | ホバー情報を取得 |
| `getCompletions(uri, position)` | 補完候補を取得 |
| `runTests(uri)` | テストを実行 |

### FileSystem

| API | 説明 |
|-----|------|
| `MemFs` | インメモリ fs (TypeScript) |
| `createMemFs(files)` | 初期ファイル付きで MemFs を作成 |
| `setDefaultFs(fs)` | デフォルト fs を設定 |
| `installGlobalFs(fs)` | グローバルにインストール |
| `MoonixFsAdapter` | moonix 用アダプタ |

### Project

| 関数 | 説明 |
|------|------|
| `loadProject(fs, root)` | プロジェクトを読み込み |
| `compileProject(ctx)` | プロジェクトをコンパイル |
| `compileFromFs(fs, root, target)` | fs からコンパイル |
| `compileInMemory(files, options)` | インメモリでコンパイル |

---

## プロジェクト構造

```
moonc-js/
├── src/                   # TypeScript ソース
│   ├── compiler.ts        # moonc ラッパー
│   ├── parser.ts          # パーサーラッパー
│   ├── lsp.ts             # LSP 機能
│   ├── fs.ts              # FileSystem (MemFs)
│   ├── fs-bridge.ts       # moonix 連携アダプタ
│   ├── project.ts         # プロジェクトコンパイル
│   └── index.ts           # エクスポート
├── lib/                   # MoonBit FFI ラッパー
│   ├── compiler/          # @compiler パッケージ
│   ├── parser/            # @parser パッケージ
│   └── fs/                # @fs パッケージ
├── moonbit-parser/        # moonbitlang/parser ラッパー
├── dist/                  # ビルド成果物
│   ├── moonc.js           # パッチ済み moonc
│   ├── stdlib-bundle.js   # stdlib バンドル
│   ├── parser.js          # パーサー
│   └── index.js           # メインバンドル
├── tests/                 # テスト
└── docs/                  # ドキュメント
```

## ビルド

```bash
# TypeScript ビルド (全体)
just build

# 個別ステップ
just build-moonc      # moonc をパッチしてビルド
just build-stdlib     # stdlib バンドルを生成
just build-parser     # パーサーを JS にビルド
just build-ts         # TypeScript をバンドル

# MoonBit パッケージ
just build-mbt        # MoonBit FFI ラッパーをビルド
just check-mbt        # MoonBit コードをチェック

# テスト
just test             # テスト実行
```

## ドキュメント

- [moonc API リファレンス](./docs/moonc-api.md) - moonc の仕様
- [バンドル方法](./docs/bundling.md) - moonc-worker のバンドル手順
- [テスト実行](./docs/testing.md) - moonc でテストを実行する方法
- [FileSystem アダプタ](./docs/fs-adapter.md) - fs 抽象化と moonix 連携
- [Moon ビルドシステム](./docs/moon-build-system.md) - moon.mod.json, moon.pkg.json の仕様

## License

Apache-2.0
