export const STORAGE_KEY = 'websites_List';

export const MODES = Object.freeze({
  copy: Object.freeze({
    suffix: '#c',
    label: 'enable-copy',
    allFrames: false,
    files: ['js/unlock-core.js', 'js/enable.js'],
  }),
  absolute: Object.freeze({
    suffix: '#a',
    label: 'CopyRightPlus-mode',
    allFrames: true,
    files: ['js/unlock-core.js', 'js/enableA.js'],
  }),
});

export function getOriginPatterns(hostname) {
  const host = typeof hostname === 'string' ? hostname.trim().toLowerCase() : '';
  if (!host || /[\s#]/.test(host)) return [];
  return [`https://${host}/*`, `http://${host}/*`];
}

export function getHostname(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.hostname.toLowerCase() || null;
  } catch {
    return null;
  }
}

export function parseRule(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  for (const [mode, def] of Object.entries(MODES)) {
    if (!trimmed.endsWith(def.suffix)) continue;
    const hostname = trimmed.slice(0, -def.suffix.length).trim().toLowerCase();
    if (!hostname || /[\s#]/.test(hostname)) return null;
    return {
      raw: `${hostname}${def.suffix}`,
      hostname,
      mode,
      label: def.label,
      display: `${hostname}##${def.label}`,
    };
  }
  return null;
}

export function normalizeRules(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const parsed = parseRule(item);
    if (parsed && !seen.has(parsed.raw)) {
      seen.add(parsed.raw);
      out.push(parsed.raw);
    }
  }
  return out;
}

export function getSiteState(rules, hostname) {
  const host = typeof hostname === 'string' ? hostname.trim().toLowerCase() : '';
  const list = normalizeRules(rules);
  return {
    copy: Boolean(host && list.includes(`${host}${MODES.copy.suffix}`)),
    absolute: Boolean(host && list.includes(`${host}${MODES.absolute.suffix}`)),
  };
}

export function updateMode(rules, hostname, mode, enabled) {
  const def = MODES[mode];
  const host = typeof hostname === 'string' ? hostname.trim().toLowerCase() : '';
  if (!def || !host || /[\s#]/.test(host)) {
    throw new RangeError(`Invalid rule: hostname=${hostname}, mode=${mode}`);
  }
  const entry = `${host}${def.suffix}`;
  const current = normalizeRules(rules);
  if (enabled) return current.includes(entry) ? current : [...current, entry];
  return current.filter((item) => item !== entry);
}

export function removeRule(rules, rawRule) {
  const target = parseRule(rawRule)?.raw ?? rawRule;
  return normalizeRules(rules).filter((item) => item !== target && item !== rawRule);
}

export function createRuleStore(storage = chrome.storage) {
  let queue = Promise.resolve();

  const read = async () => {
    const data = await storage.local.get([STORAGE_KEY]);
    return normalizeRules(data?.[STORAGE_KEY]);
  };

  const mutate = (fn) => {
    const task = queue.then(async () => {
      const next = fn(await read());
      await storage.local.set({ [STORAGE_KEY]: next });
      return next;
    });
    queue = task.catch(() => {});
    return task;
  };

  return {
    async list() {
      await queue;
      return read();
    },
    async setMode(hostname, mode, enabled) {
      const rules = await mutate((cur) => updateMode(cur, hostname, mode, Boolean(enabled)));
      return { rules, state: getSiteState(rules, hostname) };
    },
    async deleteRule(rawRule) {
      return mutate((cur) => removeRule(cur, rawRule));
    },
    subscribe(listener) {
      const onChanged = (changes, area) => {
        if (area === 'local' && Object.hasOwn(changes, STORAGE_KEY)) {
          listener(normalizeRules(changes[STORAGE_KEY]?.newValue));
        }
      };
      storage.onChanged?.addListener(onChanged);
      return () => storage.onChanged?.removeListener?.(onChanged);
    },
  };
}
