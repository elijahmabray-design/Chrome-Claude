// Bundles the web app into the Android project's assets (android/app/src/main/assets/www).
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, '..');
const out = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(web, '../android/app/src/main/assets/www');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(path.join(web, 'public'), out, { recursive: true });
await build({
  entryPoints: [path.join(web, 'src/main.js')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['chrome100'],
  outfile: path.join(out, 'app.js'),
  sourcemap: false,
  legalComments: 'none',
});
console.log('built →', out);
