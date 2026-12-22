// macOS permissions the app uses ([{ id, on }], empty on Windows). Kept fresh while something shows them.
import { useEffect, useState } from 'react';
import { bridge } from './api.js';

export function usePerms() {
  const [list, setList] = useState(null);
  useEffect(() => {
    let live = true;
    const read = () => bridge.perms?.().then((l) => live && setList((o) => (JSON.stringify(o) === JSON.stringify(l) ? o : l))).catch(() => {});
    read();
    const t = setInterval(read, 2000);
    return () => ((live = false), clearInterval(t));
  }, []);
  return list;
}
