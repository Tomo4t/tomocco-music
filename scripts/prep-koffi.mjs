// Put koffi's prebuilt macOS binaries where koffi looks for them (used by electron/macwin.cjs).
import fs from 'fs';
for (const arch of ['arm64', 'x64']) {
  const src = `vendor-koffi/darwin_${arch}.node`;
  const dir = `node_modules/koffi/build/koffi/darwin_${arch}`;
  if (!fs.existsSync(src)) continue;
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(src, `${dir}/koffi.node`);
}
console.log('koffi mac binaries ready');
