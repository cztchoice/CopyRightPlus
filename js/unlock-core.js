(function () {
  'use strict';
  if (globalThis.__crpUnlock) return;

  const STYLE_ID = 'copyright-plus-user-select-style';
  const CSS = `* {
  -webkit-user-select: text !important;
  -moz-user-select: text !important;
  -ms-user-select: text !important;
  user-select: text !important;
}`;
  const DOC_HANDLERS = ['oncontextmenu', 'onselectstart', 'ondragstart', 'onmousedown'];
  const BODY_HANDLERS = [...DOC_HANDLERS, 'oncut', 'oncopy', 'onpaste'];
  const COPY_EVENTS = ['copy', 'cut', 'paste', 'select', 'selectstart'];
  const ABS_EVENTS = [
    ...COPY_EVENTS,
    'contextmenu', 'mouseup', 'mousedown', 'keyup', 'keydown', 'drag', 'dragstart',
  ];

  const tracked = new WeakMap();
  const stop = (e) => e.stopPropagation();

  function getState(doc) {
    let s = tracked.get(doc);
    if (!s) {
      s = { events: new Set(), timerPending: false };
      tracked.set(doc, s);
    }
    return s;
  }

  function injectStyle(doc) {
    if (doc.getElementById?.(STYLE_ID)) return;
    const container = doc.head || doc.documentElement;
    if (!container) return;
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    container.appendChild(style);
  }

  function registerEvents(doc, events) {
    const { events: seen } = getState(doc);
    for (const type of events) {
      if (!seen.has(type)) {
        seen.add(type);
        doc.addEventListener(type, stop, true);
      }
    }
  }

  function applyCopy(doc, host = globalThis) {
    if (!doc) return;
    injectStyle(doc);
    for (const el of doc.querySelectorAll('*')) {
      if (el?.style?.userSelect === 'none') el.style.userSelect = 'auto';
    }
    for (const prop of DOC_HANDLERS) doc[prop] = null;
    if (doc.body) {
      for (const prop of BODY_HANDLERS) doc.body[prop] = null;
    }
    registerEvents(doc, COPY_EVENTS);

    const state = getState(doc);
    if (!state.timerPending && typeof host?.setTimeout === 'function') {
      state.timerPending = true;
      host.setTimeout(() => {
        state.timerPending = false;
        doc.oncontextmenu = null;
      }, 2000);
    }
  }

  function applyAbsolute(doc) {
    if (!doc) return;
    injectStyle(doc);
    registerEvents(doc, ABS_EVENTS);
  }

  globalThis.__crpUnlock = Object.freeze({ applyCopy, applyAbsolute });
})();
