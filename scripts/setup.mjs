// WASM ファイルをセットアップ
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.join(__dirname, "..");
const tmpDir = path.join(projectRoot, "tmp");
const assetsDir = path.join(projectRoot, "assets");

// assets ディレクトリを作成
fs.mkdirSync(assetsDir, { recursive: true });

// moonc.wasm をコピー
const wasmAssetsDir = path.join(tmpDir, "moonc.assets");
if (!fs.existsSync(wasmAssetsDir)) {
  console.error("moonc.wasm not found in tmp/moonc.assets/");
  console.error("Run: gh release download --repo moonbitlang/moonbit-compiler -D ./tmp && tar xzf ./tmp/moonbit-wasm.tar.gz -C ./tmp");
  process.exit(1);
}

const wasmFiles = fs.readdirSync(wasmAssetsDir);
const wasmFile = wasmFiles.find((f) => f.endsWith(".wasm"));

if (!wasmFile) {
  console.error("No .wasm file found in tmp/moonc.assets/");
  process.exit(1);
}

const src = path.join(wasmAssetsDir, wasmFile);
const dst = path.join(assetsDir, "moonc.wasm");

fs.copyFileSync(src, dst);
console.log(`Copied ${src} -> ${dst}`);
console.log(`Size: ${(fs.statSync(dst).size / 1024 / 1024).toFixed(2)} MB`);
