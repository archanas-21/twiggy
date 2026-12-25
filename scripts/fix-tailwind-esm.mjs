// Next 16's require-hook blocks require() of pure-ESM packages, but @tailwindcss/node (CJS) requires
// "magic-string". Its nested copy is ESM-only while the hoisted root copy ships CJS, so hide the nested
// copy and let resolution fall back to the root one. Safe to re-run; no-op once handled.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const nested = path.join(root, 'node_modules', '@tailwindcss', 'node', 'node_modules', 'magic-string');
const pkgPath = path.join(nested, 'package.json');

if (fs.existsSync(pkgPath)) {
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const dot = pkg.exports?.['.'];
    const esmOnly = typeof dot === 'string' || (dot && typeof dot === 'object' && !dot.require);
    if (esmOnly) {
      const bak = path.join(path.dirname(nested), 'magic-string.esm-bak');
      fs.rmSync(bak, { recursive: true, force: true });
      fs.renameSync(nested, bak);
      console.log('[fix-tailwind-esm] moved nested ESM-only magic-string aside; using hoisted CJS copy.');
    }
  } catch (err) {
    console.warn('[fix-tailwind-esm] skipped:', err?.message ?? err);
  }
}
