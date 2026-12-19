import fs from 'node:fs';
import path from 'node:path';
import { MODES } from '../js/rules.js';

const ROOT = path.resolve(import.meta.dir, '..');
const transpiler = new Bun.Transpiler({ loader: 'js' });
const errors = [];
const check = (ok, msg) => { if (!ok) errors.push(msg); };
const scan = (pat) => [...new Bun.Glob(pat).scanSync({ cwd: ROOT, onlyFiles: true })].map((p) => p.replaceAll('\\', '/')).sort();

// 1. Manifest, permissions & version sync
const manifest = await Bun.file(path.join(ROOT, 'manifest.json')).json();
const pkg = await Bun.file(path.join(ROOT, 'package.json')).json();
check(manifest.manifest_version === 3, 'manifest_version must be 3');
check(manifest.background?.service_worker === 'background.js' && manifest.background?.type === 'module', 'background must be ESM service worker');
check(manifest.options_page === 'options.html', 'options_page must be options.html');
check(!('host_permissions' in manifest), 'host_permissions must not be declared');
check(
  JSON.stringify([...(manifest.optional_host_permissions ?? [])].sort()) === JSON.stringify(['http://*/*', 'https://*/*']),
  'optional_host_permissions must be strictly ["http://*/*", "https://*/*"]'
);
check(JSON.stringify([...(manifest.permissions ?? [])].sort()) === JSON.stringify(['activeTab', 'scripting', 'storage']), 'permissions must be activeTab/scripting/storage');
check(pkg.version === manifest.version, `package.json (${pkg.version}) must match manifest.json (${manifest.version})`);

const optHtml = await Bun.file(path.join(ROOT, 'options.html')).text();
const verMatch = optHtml.match(/Version\s+(\d+\.\d+\.\d+)/);
if (verMatch) check(verMatch[1] === manifest.version, `options.html (${verMatch[1]}) must match manifest.json (${manifest.version})`);

for (const rel of [
  manifest.action?.default_popup,
  manifest.background?.service_worker,
  manifest.options_page,
  ...Object.values(manifest.action?.default_icon ?? {}),
  ...Object.values(manifest.icons ?? {}),
  ...Object.values(MODES).flatMap((m) => m.files),
]) {
  check(fs.existsSync(path.join(ROOT, rel)), `missing referenced file: ${rel}`);
}

for (const dead of ['background.html', 'js/injection.js']) {
  check(!fs.existsSync(path.join(ROOT, dead)), `legacy MV2 file must not exist: ${dead}`);
}

// 2. HTML & CSS integrity
for (const html of ['popup.html', 'options.html']) {
  const text = await Bun.file(path.join(ROOT, html)).text();
  check((text.match(/<div\b/gi) ?? []).length === (text.match(/<\/div>/gi) ?? []).length, `${html}: unbalanced <div>`);
  check(!/\son[a-z]+\s*=/i.test(text), `${html}: inline event handlers forbidden`);
  for (const [, attrs] of text.matchAll(/<script\b([^>]*)>/gi)) {
    check(/type\s*=\s*["']module["']/i.test(attrs), `${html}: script must use type="module"`);
  }
  for (const [, asset] of text.matchAll(/\b(?:src|href)\s*=\s*["'](\/[^"']+)["']/gi)) {
    check(fs.existsSync(path.join(ROOT, asset.slice(1))), `${html}: missing asset ${asset}`);
  }
}

for (const css of ['css/popup.css', 'css/options.css']) {
  const text = await Bun.file(path.join(ROOT, css)).text();
  for (const [, asset] of text.matchAll(/url\(\s*['"]?(\/[^'")]+)['"]?\s*\)/gi)) {
    check(fs.existsSync(path.join(ROOT, asset.slice(1))), `${css}: missing asset ${asset}`);
  }
  for (const dead of [/\.technomare(?![-\w])/, /\.post(?![-\w])/, /\.browsers(?![-\w])/, /\.table-action(?![-\w])/, /\.money-info(?![-\w])/]) {
    check(!dead.test(text), `${css}: contains deleted selector ${dead}`);
  }
}

// 3. Syntax + runtime SSOT & security guardrails
const runtimeJs = ['background.js', 'popup.js', 'options.js', ...scan('js/**/*.js')];
const allJs = [...runtimeJs, ...scan('scripts/**/*.js'), ...scan('tests/**/*.js')];

for (const rel of allJs) {
  const code = await Bun.file(path.join(ROOT, rel)).text();
  try {
    transpiler.scan(code);
  } catch (err) {
    errors.push(`${rel}: syntax error: ${err.message}`);
  }
}

for (const rel of runtimeJs) {
  const code = await Bun.file(path.join(ROOT, rel)).text();
  if (rel !== 'js/rules.js') {
    check(!code.includes('websites_List'), `${rel}: storage key owned exclusively by js/rules.js`);
    check(!/['"]#[ca]['"]/.test(code), `${rel}: rule suffix owned exclusively by js/rules.js`);
  }
  check(!/\.innerHTML\b/.test(code), `${rel}: .innerHTML forbidden`);
  check(!/\bchrome\.extension\b/.test(code), `${rel}: MV2 chrome.extension forbidden`);
  check(!/\b(eval|new\s+Function)\s*\(/.test(code), `${rel}: dynamic eval forbidden`);
}

if (errors.length) {
  console.error(`Check failed (${errors.length}):\n` + errors.map((e) => `  - ${e}`).join('\n'));
  process.exit(1);
}
console.log(`Check passed (${allJs.length} JS files verified, 0 violations).`);
