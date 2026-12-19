import {
  MODES,
  createRuleStore,
  getHostname,
  getOriginPatterns,
  getSiteState,
  parseRule,
} from './js/rules.js';

const EXPECTED_PERM_ERR =
  /cannot access contents of|cannot access a chrome:\/\/|missing host permission|extensions gallery|frame with id .* was removed|no tab with id/i;

export function createBackground({ store, tabs, scripting, permissions, logger = console }) {
  async function getActiveTab() {
    const [tab] = await tabs.query({ currentWindow: true, active: true });
    return tab ?? null;
  }

  async function inject(tabId, modeKeys, silentPermErrors = false) {
    for (const key of modeKeys) {
      const def = MODES[key];
      const target = def.allFrames ? { tabId, allFrames: true } : { tabId };
      try {
        await scripting.executeScript({ target, files: def.files });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!silentPermErrors || !EXPECTED_PERM_ERR.test(msg)) {
          logger.error('CopyRight+ injection failed:', key, tabId, err);
        }
      }
    }
  }

  async function revokePermissionIfUnused(hostname, rules) {
    if (!hostname || typeof permissions?.remove !== 'function') return;
    const state = getSiteState(rules, hostname);
    if (!state.copy && !state.absolute) {
      const origins = getOriginPatterns(hostname);
      if (origins.length) await permissions.remove({ origins }).catch(() => {});
    }
  }

  async function handleMessage(msg) {
    if (!msg || typeof msg !== 'object') return { ok: false, error: 'Invalid message' };

    if (msg.type === 'delete-rule') {
      if (typeof msg.rule !== 'string' || !msg.rule.trim()) {
        return { ok: false, error: 'Invalid rule' };
      }
      const parsed = parseRule(msg.rule);
      const rules = await store.deleteRule(msg.rule);
      await revokePermissionIfUnused(parsed?.hostname, rules);
      return { ok: true, rules };
    }

    const tab = await getActiveTab();
    const hostname = getHostname(tab?.url);
    if (!tab || tab.id == null || !hostname) {
      return msg.type === 'get-state'
        ? { ok: true, supported: false, hostname: null, tabId: tab?.id ?? null, state: { copy: false, absolute: false } }
        : { ok: false, error: 'Unsupported page' };
    }

    if (msg.type === 'get-state') {
      const state = getSiteState(await store.list(), hostname);
      const activeModes = Object.keys(MODES).filter((key) => state[key]);
      if (activeModes.length) await inject(tab.id, activeModes);
      return { ok: true, supported: true, hostname, tabId: tab.id, state };
    }

    if (msg.type === 'set-mode') {
      if (!Object.hasOwn(MODES, msg.mode) || typeof msg.enabled !== 'boolean') {
        return { ok: false, error: 'Invalid mode' };
      }
      const { rules, state } = await store.setMode(hostname, msg.mode, msg.enabled);
      if (msg.enabled) await inject(tab.id, [msg.mode]);
      else await revokePermissionIfUnused(hostname, rules);
      return { ok: true, supported: true, hostname, tabId: tab.id, state };
    }

    return { ok: false, error: 'Unknown message' };
  }

  async function handleTabUpdated(tabId, changeInfo, tab) {
    if (changeInfo?.status !== 'complete') return;
    const hostname = getHostname(tab?.url);
    if (!hostname) return;
    const state = getSiteState(await store.list(), hostname);
    const activeModes = Object.keys(MODES).filter((key) => state[key]);
    if (activeModes.length) await inject(tabId, activeModes, true);
  }

  return { handleMessage, handleTabUpdated };
}

if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
  const bg = createBackground({
    store: createRuleStore(chrome.storage),
    tabs: chrome.tabs,
    scripting: chrome.scripting,
    permissions: chrome.permissions,
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg?.type) return false;
    bg.handleMessage(msg)
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  });

  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    void bg.handleTabUpdated(tabId, changeInfo, tab);
  });
}
