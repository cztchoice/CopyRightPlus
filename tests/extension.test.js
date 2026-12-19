import { expect, test } from 'bun:test';

import { createBackground } from '../background.js';
import {
  MODES,
  STORAGE_KEY,
  createRuleStore,
  getHostname,
  getSiteState,
  normalizeRules,
  parseRule,
  removeRule,
  updateMode,
} from '../js/rules.js';
import { initOptions } from '../options.js';
import { initPopup } from '../popup.js';

function fakeStorage(initial = []) {
  const data = { [STORAGE_KEY]: structuredClone(initial) };
  const listeners = new Set();
  return {
    local: {
      async get() { return structuredClone(data); },
      async set(patch) {
        const changes = {};
        for (const [k, v] of Object.entries(patch)) {
          changes[k] = { oldValue: structuredClone(data[k]), newValue: structuredClone(v) };
          data[k] = structuredClone(v);
        }
        for (const fn of listeners) fn(changes, 'local');
      },
    },
    onChanged: {
      addListener: (fn) => listeners.add(fn),
      removeListener: (fn) => listeners.delete(fn),
    },
    snapshot: () => structuredClone(data[STORAGE_KEY]),
  };
}

function fakeEl(tag = 'div') {
  const classes = new Set();
  const listeners = new Map();
  return {
    tag,
    className: '',
    dataset: {},
    children: [],
    textContent: '',
    src: '',
    title: '',
    classList: {
      toggle(name, force) { force ? classes.add(name) : classes.delete(name); },
      contains: (name) => classes.has(name),
    },
    appendChild(c) { this.children.push(c); return c; },
    replaceChildren(...nodes) { this.children = nodes; },
    addEventListener(type, fn) { (listeners.get(type) ?? listeners.set(type, []).get(type)).push(fn); },
    click() { for (const fn of listeners.get('click') ?? []) fn({ type: 'click', preventDefault() {} }); },
  };
}

function fakeDoc(map) {
  return {
    querySelector: (sel) => map[sel] ?? null,
    createElement: (tag) => fakeEl(tag),
    addEventListener() {},
  };
}

test('rules: URL filtering, #c/#a parsing, deduplication, and immutable updates', () => {
  expect(getHostname('https://Example.COM/p')).toBe('example.com');
  expect(getHostname('chrome://extensions')).toBeNull();
  expect(getHostname('not-a-url')).toBeNull();

  expect(parseRule('Example.com#c')).toEqual({
    raw: 'example.com#c',
    hostname: 'example.com',
    mode: 'copy',
    label: 'enable-copy',
    display: 'example.com##enable-copy',
  });
  expect(parseRule('bad')).toBeNull();

  expect(normalizeRules(['A.com#c', 'a.com#c', 'bad', 'b.com#a'])).toEqual(['a.com#c', 'b.com#a']);

  let rules = updateMode([], 'a.com', 'copy', true);
  rules = updateMode(rules, 'a.com', 'copy', true);
  rules = updateMode(rules, 'a.com', 'absolute', true);
  expect(getSiteState(rules, 'a.com')).toEqual({ copy: true, absolute: true });
  expect(removeRule(rules, 'A.COM#c')).toEqual(['a.com#a']);
});

test('ruleStore serializes concurrent writes and handles cold delete', async () => {
  const storage = fakeStorage(['old.com#c']);
  const origGet = storage.local.get;
  storage.local.get = async () => { await Bun.sleep(5); return origGet(); };
  const store = createRuleStore(storage);

  await Promise.all([
    store.deleteRule('old.com#c'),
    store.setMode('a.com', 'copy', true),
    store.setMode('b.com', 'absolute', true),
  ]);
  expect(await store.list()).toEqual(['a.com#c', 'b.com#a']);
});

test('background activates saved rules, toggles modes, handles cold delete and tab updates', async () => {
  const storage = fakeStorage(['example.com#c', 'other.com#a']);
  const executed = [];
  const errors = [];
  const bg = createBackground({
    store: createRuleStore(storage),
    tabs: { async query() { return [{ id: 7, url: 'https://example.com/article' }]; } },
    scripting: {
      async executeScript(d) {
        executed.push(d);
        if (d.target.tabId === 99) throw new Error('Missing host permission');
      },
    },
    logger: { error: (...a) => errors.push(a) },
  });

  const stateRes = await bg.handleMessage({ type: 'get-state' });
  expect(stateRes).toEqual({
    ok: true,
    supported: true,
    hostname: 'example.com',
    tabId: 7,
    state: { copy: true, absolute: false },
  });
  expect(executed[0]).toEqual({ target: { tabId: 7 }, files: MODES.copy.files });

  const setRes = await bg.handleMessage({ type: 'set-mode', mode: 'absolute', enabled: true });
  expect(setRes.state).toEqual({ copy: true, absolute: true });
  expect(executed[1]).toEqual({ target: { tabId: 7, allFrames: true }, files: MODES.absolute.files });

  const delRes = await bg.handleMessage({ type: 'delete-rule', rule: 'other.com#a' });
  expect(delRes.rules).toEqual(['example.com#c', 'example.com#a']);

  // Expected activeTab permission errors during passive tab updates stay silent
  await bg.handleTabUpdated(99, { status: 'complete' }, { url: 'https://example.com/' });
  expect(errors.length).toBe(0);
});

test('popup renders state, toggles modes, shows reload on disable, and handles unsupported pages', async () => {
  const storage = fakeStorage(['example.com#c']);
  let activeUrl = 'https://example.com/';
  const bg = createBackground({
    store: createRuleStore(storage),
    tabs: { async query() { return [{ id: 12, url: activeUrl }]; } },
    scripting: { async executeScript() {} },
  });

  const els = {
    '.container': fakeEl(),
    '.state': fakeEl(),
    '.state span': fakeEl('span'),
    '.enable-copy': fakeEl(),
    '.enable-copy img': fakeEl('img'),
    '.abs-mode': fakeEl(),
    '.abs-mode img': fakeEl('img'),
    '.reload': fakeEl(),
    '.settings': fakeEl(),
  };

  const reloaded = [];
  const popup = await initPopup({
    document: fakeDoc(els),
    runtime: { sendMessage: (m) => bg.handleMessage(m), openOptionsPage() {} },
    tabs: { reload: (id) => reloaded.push(id), create() {} },
    window: { close() {} },
  });

  expect(els['.state span'].textContent).toBe('Enabled');
  expect(els['.enable-copy img'].src).toBe('/images/on.png');

  await popup.toggle('copy');
  expect(els['.state span'].textContent).toBe('Not Enabled');
  expect(els['.reload'].classList.contains('is-visible')).toBe(true);
  els['.reload'].click();
  expect(reloaded).toEqual([12]);

  // Unsupported page
  activeUrl = 'chrome://settings';
  await initPopup({
    document: fakeDoc(els),
    runtime: { sendMessage: (m) => bg.handleMessage(m) },
    tabs: { reload() {}, create() {} },
    window: { close() {} },
  });
  expect(els['.container'].classList.contains('is-unsupported')).toBe(true);
  expect(els['.state span'].textContent).toBe('Unable to run on this page');
});

test('popup Auto-Enable stays disabled until a mode is on, requests/revokes single-site origins, and cleans up on rule removal', async () => {
  const storage = fakeStorage([]);
  const grantedOrigins = new Set();
  let allowNextRequest = true;
  const permissions = {
    async contains({ origins }) { return origins.every((o) => grantedOrigins.has(o)); },
    async request({ origins }) {
      if (!allowNextRequest) return false;
      for (const o of origins) grantedOrigins.add(o);
      return true;
    },
    async remove({ origins }) {
      for (const o of origins) grantedOrigins.delete(o);
      return true;
    },
  };

  const bg = createBackground({
    store: createRuleStore(storage),
    tabs: { async query() { return [{ id: 5, url: 'https://news.example.com/a' }]; } },
    scripting: { async executeScript() {} },
    permissions,
  });

  const els = {
    '.container': fakeEl(),
    '.state': fakeEl(),
    '.state span': fakeEl('span'),
    '.enable-copy': fakeEl(),
    '.enable-copy img': fakeEl('img'),
    '.abs-mode': fakeEl(),
    '.abs-mode img': fakeEl('img'),
    '.auto-enable': fakeEl(),
    '.auto-enable img': fakeEl('img'),
    '.reload': fakeEl(),
    '.settings': fakeEl(),
  };

  const popup = await initPopup({
    document: fakeDoc(els),
    runtime: { sendMessage: (m) => bg.handleMessage(m) },
    tabs: { reload() {}, create() {} },
    permissions,
    window: { close() {} },
  });

  // Disabled when no mode is active; clicking does NOT prompt for permission
  expect(els['.auto-enable'].classList.contains('is-disabled')).toBe(true);
  await popup.toggleAutoEnable();
  expect(grantedOrigins.size).toBe(0);

  // Turning on Enable Copy unlocks Auto-Enable without prompting
  await popup.toggle('copy');
  expect(els['.auto-enable'].classList.contains('is-disabled')).toBe(false);
  expect(grantedOrigins.size).toBe(0);

  // Denied permission leaves Auto-Enable off
  allowNextRequest = false;
  await popup.toggleAutoEnable();
  expect(els['.auto-enable img'].src).toBe('/images/off.png');

  // Granted permission requests exact site origins
  allowNextRequest = true;
  await popup.toggleAutoEnable();
  expect([...grantedOrigins].sort()).toEqual(['http://news.example.com/*', 'https://news.example.com/*']);
  expect(els['.auto-enable img'].src).toBe('/images/on.png');

  // Turning off last mode automatically revokes site permission & disables Auto-Enable
  await popup.toggle('copy');
  expect(grantedOrigins.size).toBe(0);
  expect(els['.auto-enable'].classList.contains('is-disabled')).toBe(true);
  expect(els['.auto-enable img'].src).toBe('/images/off.png');

  // Deleting last rule via options also revokes site permission
  await popup.toggle('absolute');
  await popup.toggleAutoEnable();
  expect(grantedOrigins.size).toBe(2);
  await bg.handleMessage({ type: 'delete-rule', rule: 'news.example.com#a' });
  expect(grantedOrigins.size).toBe(0);
});

test('options renders safely with textContent, shows manifest version, deletes and live-syncs', async () => {
  const storage = fakeStorage(['<xss>.test#a']);
  const store = createRuleStore(storage);
  const bg = createBackground({
    store,
    tabs: { async query() { return []; } },
    scripting: { async executeScript() {} },
  });

  const els = { '#user-list': fakeEl(), '.list-empty': fakeEl(), '.content-info-ver': fakeEl('span') };
  const opts = await initOptions({
    document: fakeDoc(els),
    store,
    runtime: { getManifest: () => ({ version: '1.2.0' }), sendMessage: (m) => bg.handleMessage(m) },
  });

  expect(els['.content-info-ver'].textContent).toBe('Version 1.2.0 (Google Chrome)');
  expect(els['#user-list'].children[0].children[0].textContent).toBe('<xss>.test##CopyRightPlus-mode');
  expect(els['.list-empty'].classList.contains('is-hidden')).toBe(true);

  await opts.deleteRule('<xss>.test#a');
  expect(els['#user-list'].children.length).toBe(0);
  expect(els['.list-empty'].classList.contains('is-hidden')).toBe(false);

  await store.setMode('live.org', 'copy', true);
  expect(els['#user-list'].children.length).toBe(1);
  opts.destroy();
});
