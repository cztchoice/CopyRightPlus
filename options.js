import { createRuleStore, parseRule } from './js/rules.js';

export async function initOptions({ document: doc, store, runtime }) {
  const listEl = doc.querySelector('#user-list');
  const emptyEl = doc.querySelector('.list-empty');
  const versionEl = doc.querySelector('.content-info-ver');

  const version = runtime?.getManifest?.()?.version;
  if (versionEl && version) {
    versionEl.textContent = `Version ${version} (Google Chrome)`;
  }

  async function deleteRule(raw) {
    const res = await runtime?.sendMessage?.({ type: 'delete-rule', rule: raw });
    render(res?.ok && Array.isArray(res.rules) ? res.rules : await store.deleteRule(raw));
  }

  function render(rawRules) {
    if (!listEl) return;
    const rows = (Array.isArray(rawRules) ? rawRules : [])
      .map(parseRule)
      .filter(Boolean)
      .map((rule) => {
        const row = doc.createElement('div');
        row.className = 'table-row';

        const label = doc.createElement('div');
        label.className = 'row-label';
        label.dataset.url = rule.hostname;
        label.dataset.mode = rule.label;
        label.textContent = rule.display;

        const del = doc.createElement('i');
        del.className = 'row-delete';
        del.dataset.mode = rule.label;
        del.title = 'Delete';
        del.addEventListener('click', () => void deleteRule(rule.raw));

        row.appendChild(label);
        row.appendChild(del);
        return row;
      });

    listEl.replaceChildren(...rows);
    emptyEl?.classList.toggle('is-hidden', rows.length > 0);
  }

  render(await store.list());
  const unsubscribe = store.subscribe(render);
  return { render, deleteRule, destroy: unsubscribe };
}

if (typeof chrome !== 'undefined' && typeof document !== 'undefined') {
  const boot = () =>
    void initOptions({ document, store: createRuleStore(chrome.storage), runtime: chrome.runtime });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}
