import { expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';

import { collectFiles, packExtension } from '../scripts/pack.js';

const ROOT = path.resolve(import.meta.dir, '..');

function runScriptsInFakePage(files, { hasHead = true, hasBody = true, elements = [] } = {}) {
  const styles = [];
  const listeners = [];
  const timers = [];

  const doc = {
    head: hasHead ? { appendChild: (n) => styles.push(n) } : null,
    documentElement: { appendChild: (n) => styles.push(n) },
    body: hasBody
      ? { oncontextmenu: () => false, oncopy: () => false, onpaste: () => false, oncut: () => false }
      : null,
    oncontextmenu: () => false,
    onselectstart: () => false,
    ondragstart: () => false,
    onmousedown: () => false,
    createElement: (tag) => ({ tag, id: '', textContent: '' }),
    getElementById: (id) => styles.find((s) => s.id === id) ?? null,
    querySelectorAll: () => elements,
    addEventListener: (type, fn, capture) => listeners.push({ type, fn, capture }),
  };

  const sandbox = { document: doc, setTimeout: (fn, ms) => timers.push({ fn, ms }) };
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);
  const run = (list) => {
    for (const f of list) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  };
  run(files);
  return { doc, styles, listeners, timers, run };
}

test('enable.js & enableA.js unlock idempotently and handle missing head/body', () => {
  const blocked = { style: { userSelect: 'none' } };
  const page = runScriptsInFakePage(['js/unlock-core.js', 'js/enable.js'], { elements: [blocked] });

  expect(page.styles.length).toBe(1);
  expect(blocked.style.userSelect).toBe('auto');
  expect(page.doc.oncontextmenu).toBeNull();
  expect(page.doc.body.oncopy).toBeNull();
  expect(page.listeners.map((l) => l.type)).toEqual(['copy', 'cut', 'paste', 'select', 'selectstart']);
  expect(page.timers.length).toBe(1);

  // Re-running must not duplicate style, listeners, or timer
  page.run(['js/unlock-core.js', 'js/enable.js']);
  expect(page.styles.length).toBe(1);
  expect(page.listeners.length).toBe(5);
  expect(page.timers.length).toBe(1);

  // Upgrading to absolute mode adds only the 7 missing events (12 unique total)
  page.run(['js/unlock-core.js', 'js/enableA.js']);
  expect(page.styles.length).toBe(1);
  expect(page.listeners.length).toBe(12);
  expect(new Set(page.listeners.map((l) => l.type)).size).toBe(12);

  // Safe when head and body are null
  const minimal = runScriptsInFakePage(['js/unlock-core.js', 'js/enable.js', 'js/enableA.js'], {
    hasHead: false,
    hasBody: false,
  });
  expect(minimal.styles.length).toBe(1);
  expect(minimal.listeners.length).toBe(12);
});

test('packExtension builds a clean Chrome Web Store ZIP with only runtime files', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crp-pack-'));
  try {
    const res = await packExtension({ rootDir: ROOT, outDir: tmp });
    const bytes = await Bun.file(res.outputPath).bytes();
    expect([...bytes.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);

    const files = await new Bun.Archive(bytes).files();
    const names = [...files.keys()].sort();
    expect(names).toEqual([...collectFiles(ROOT)].sort());
    expect(names).toContain('manifest.json');
    expect(names).toContain('js/rules.js');
    expect(names.every((n) => !n.includes('\\') && !n.startsWith('/'))).toBe(true);
    expect(names.some((n) => /^(tests|scripts|docs|\.github|dist)\/|^(package\.json|README\.md)$/.test(n))).toBe(false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
