// Sign-in window only: make the page look like Firefox so Google allows the sign-in.
try {
  Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => undefined, configurable: true });
} catch {}
try {
  Object.defineProperty(Navigator.prototype, 'vendor', { get: () => '', configurable: true });
} catch {}
try {
  delete window.chrome;
} catch {}
