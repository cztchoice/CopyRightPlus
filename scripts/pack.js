import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dir, '..');
const INCLUDE_FILES = ['manifest.json', 'background.js', 'popup.html', 'popup.js', 'options.html', 'options.js', 'LICENSE'];
const INCLUDE_DIRS = ['css', 'images', 'js'];

export function collectFiles(rootDir = ROOT) {
  const files = [];
  for (const file of INCLUDE_FILES) {
    if (!fs.existsSync(path.join(rootDir, file))) throw new Error(`Missing required file: ${file}`);
    files.push(file);
  }
  for (const dir of INCLUDE_DIRS) {
    const matched = [...new Bun.Glob(`${dir}/**/*`).scanSync({ cwd: rootDir, onlyFiles: true })]
      .map((p) => p.replaceAll('\\', '/'))
      .filter((p) => !p.split('/').some((seg) => seg.startsWith('.')))
      .sort();
    files.push(...matched);
  }
  return files;
}

export async function packExtension({ rootDir = ROOT, outDir = path.join(ROOT, 'dist') } = {}) {
  const manifest = await Bun.file(path.join(rootDir, 'manifest.json')).json();
  const files = collectFiles(rootDir);
  const entries = {};
  for (const rel of files) {
    entries[rel] = await Bun.file(path.join(rootDir, rel)).bytes();
  }

  const zipBytes = await new Bun.Archive(entries, { format: 'zip' }).bytes();
  fs.mkdirSync(outDir, { recursive: true });

  const filename = `copyright-plus-v${manifest.version}.zip`;
  const outputPath = path.join(outDir, filename);
  await Bun.write(outputPath, zipBytes);
  return { outputPath, filename, version: manifest.version, files, bytes: zipBytes.length };
}

if (import.meta.main) {
  const res = await packExtension();
  console.log(`Packed ${res.files.length} files into dist/${res.filename} (${(res.bytes / 1024).toFixed(1)} KB).`);
}
