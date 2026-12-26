// On music.youtube.com (the hidden player page), before anything else: the narrow channel back to the app.
(() => {
  const port = window.__tmPort;
  if (!port || window.__tmCall || window.top !== window) return;
  const say = (kind, id, json) => port.postMessage(kind + '|' + id + '|' + json);
  const text = (v) => JSON.stringify(v ?? null) ?? 'null';
  window.__tmBridge = {
    emit: (type, data) => {
      try {
        say('e', type, text(data));
      } catch {}
    },
  };
  const own = {
    online: () => fetch('/generate_204?' + Date.now(), { cache: 'no-store' }).then((r) => r.status < 500, () => false),
  };
  window.__tmCall = (id, f, a) => {
    Promise.resolve()
      .then(() => {
        if (own[f]) return own[f]();
        if (!window.__tm) throw new Error('YouTube Music did not load');
        return window.__tm[f](...a);
      })
      .then((v) => say('r', id, '1' + text(v)), (e) => say('r', id, '0' + text(String(e?.message || e))));
  };
})();
