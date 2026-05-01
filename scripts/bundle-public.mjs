import { cp, rm, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const src = join(root, 'frontend', 'dist');
const dst = join(root, 'dist', 'public');

if (!existsSync(src)) {
  console.error(`[bundle:public] missing ${src} — run build:fe first`);
  process.exit(1);
}

await rm(dst, { recursive: true, force: true });
await mkdir(dirname(dst), { recursive: true });
await cp(src, dst, { recursive: true });
console.log(`[bundle:public] copied ${src} -> ${dst}`);
