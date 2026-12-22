// Put koffi's prebuilt binaries where koffi looks for them (used by electron/macwin.cjs and winwin.cjs).
import fs from 'fs';
for (const arch of ['darwin_arm64', 'darwin_x64', 'win32_x64']) {
  const src = `vendor-koffi/${arch}.node`;
  const dir = `node_modules/koffi/build/koffi/${arch}`;
  if (!fs.existsSync(src)) continue;
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(src, `${dir}/koffi.node`);
}
console.log('koffi binaries ready');
