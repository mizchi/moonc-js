// stdlib データを生成するスクリプト
// _backup/dist-old/stdlib-bundle.js から assets/stdlib-{target}.json を生成

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.join(__dirname, "..");
const assetsDir = path.join(projectRoot, "assets");

// assets ディレクトリを作成
fs.mkdirSync(assetsDir, { recursive: true });

// stdlib-bundle.js の場所を探す
const possiblePaths = [
  path.join(projectRoot, "_backup", "dist-old", "stdlib-bundle.js"),
  path.join(projectRoot, "dist", "stdlib-bundle.js"),
];

let stdlibBundlePath = null;
for (const p of possiblePaths) {
  if (fs.existsSync(p)) {
    stdlibBundlePath = p;
    break;
  }
}

if (!stdlibBundlePath) {
  console.error("stdlib-bundle.js not found");
  console.error("Checked paths:", possiblePaths);
  process.exit(1);
}

console.log(`Using: ${stdlibBundlePath}`);

// stdlib-bundle.js を動的に読み込み
const { getStdMiFiles, getCoreCore } = await import(stdlibBundlePath);

const targets = ["js", "wasm-gc"];

for (const target of targets) {
  console.log(`Generating stdlib for ${target}...`);

  const miFiles = getStdMiFiles(target);
  const coreCore = getCoreCore(target);

  // Base64 エンコード
  const miFilesObj = {};
  for (const [filePath, data] of miFiles) {
    miFilesObj[filePath] = Buffer.from(data).toString("base64");
  }
  const coreCoreBase64 = Buffer.from(coreCore).toString("base64");

  const json = {
    target,
    miFiles: miFilesObj,
    coreCore: coreCoreBase64,
  };

  const outputPath = path.join(assetsDir, `stdlib-${target}.json`);
  fs.writeFileSync(outputPath, JSON.stringify(json));

  // サイズを表示
  const size = fs.statSync(outputPath).size;
  console.log(`  ${outputPath}: ${(size / 1024 / 1024).toFixed(2)} MB`);
  console.log(`  .mi files: ${miFiles.length}`);
  console.log(`  core.core: ${(coreCore.length / 1024).toFixed(0)} KB`);
}

console.log("\nDone!");
