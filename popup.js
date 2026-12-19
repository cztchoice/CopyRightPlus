import { getOriginPatterns } from './js/rules.js';

export async function initPopup({ document: doc, runtime, tabs, permissions, window: win }) {
  const container = doc.querySelector('.container');
  const stateBox = doc.querySelector('.state');
  const stateText = doc.querySelector('.state span');
  const copyImg = doc.querySelector('.enable-copy img');
  const absImg = doc.querySelector('.abs-mode img');
  const autoRow = doc.querySelector('.auto-enable');
  const autoImg = doc.querySelector('.auto-enable img');
  const reloadBtn = doc.querySelector('.reload');

  const ui = {
    supported: true,
    hostname: null,
    tabId: null,
    copy: false,
    absolute: false,
    autoEnable: false,
    needsReload: false,
    busy: false,
  };

  function render() {
    container?.classList.toggle('is-unsupported', !ui.supported);
    stateBox?.classList.toggle('state--unsupported', !ui.supported);
    if (!ui.supported) {
      if (stateText) stateText.textContent = 'Unable to run on this page';
      return;
    }
    const enabled = ui.copy || ui.absolute;
    if (copyImg) copyImg.src = ui.copy ? '/images/on.png' : '/images/off.png';
    if (absImg) absImg.src = ui.absolute ? '/images/on.png' : '/images/off.png';
    autoRow?.classList.toggle('is-disabled', !enabled);
    if (autoImg) autoImg.src = enabled && ui.autoEnable ? '/images/on.png' : '/images/off.png';
    reloadBtn?.classList.toggle('is-visible', ui.needsReload);
    if (stateText) stateText.textContent = enabled ? 'Enabled' : 'Not Enabled';
  }

  async function toggle(mode) {
    if (!ui.supported || ui.busy) return;
    ui.busy = true;
    const enabled = !ui[mode];
    try {
      const res = await runtime.sendMessage({ type: 'set-mode', mode, enabled });
      if (!res?.ok) return;
      ui.copy = Boolean(res.state?.copy);
      ui.absolute = Boolean(res.state?.absolute);
      if (!ui.copy && !ui.absolute) ui.autoEnable = false;
      if (!enabled) ui.needsReload = true;
      render();
    } finally {
      ui.busy = false;
    }
  }

  async function toggleAutoEnable() {
    if (!ui.supported || ui.busy || !(ui.copy || ui.absolute) || !ui.hostname || !permissions) return;
    const origins = getOriginPatterns(ui.hostname);
    if (!origins.length) return;
    ui.busy = true;
    try {
      // Must be invoked directly within user gesture (no prior await).
      if (ui.autoEnable) {
        await permissions.remove({ origins });
        ui.autoEnable = false;
      } else {
        ui.autoEnable = Boolean(await permissions.request({ origins }));
      }
      render();
    } finally {
      ui.busy = false;
    }
  }

  doc.querySelector('.enable-copy')?.addEventListener('click', () => void toggle('copy'));
  doc.querySelector('.abs-mode')?.addEventListener('click', () => void toggle('absolute'));
  autoRow?.addEventListener('click', () => void toggleAutoEnable());
  doc.addEventListener('dragstart', (e) => e.preventDefault());

  reloadBtn?.addEventListener('click', () => {
    if (ui.tabId != null) tabs.reload(ui.tabId);
    else tabs.reload();
    win.close();
  });

  doc.querySelector('.settings')?.addEventListener('click', () => {
    if (typeof runtime.openOptionsPage === 'function') runtime.openOptionsPage();
    else tabs.create({ url: 'options.html' });
    win.close();
  });

  try {
    const res = await runtime.sendMessage({ type: 'get-state' });
    ui.supported = Boolean(res?.ok && res.supported);
    if (ui.supported) {
      ui.hostname = res.hostname ?? null;
      ui.tabId = res.tabId ?? null;
      ui.copy = Boolean(res.state?.copy);
      ui.absolute = Boolean(res.state?.absolute);
      const origins = getOriginPatterns(ui.hostname);
      if (origins.length && typeof permissions?.contains === 'function') {
        ui.autoEnable = Boolean(await permissions.contains({ origins }));
      }
    }
  } catch {
    ui.supported = false;
  }

  render();
  return { getState: () => ({ ...ui }), toggle, toggleAutoEnable };
}

if (typeof chrome !== 'undefined' && typeof document !== 'undefined') {
  const boot = () =>
    void initPopup({
      document,
      runtime: chrome.runtime,
      tabs: chrome.tabs,
      permissions: chrome.permissions,
      window,
    });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}
