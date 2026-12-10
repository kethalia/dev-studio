import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { writeFile } from 'node:fs/promises';
import { bundleNotices } from './bundle-notices.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const result = await build({
  absWorkingDir: root,
  entryPoints: ['apps/desktop/entry.jsx'],
  outfile: 'apps/desktop/generated/desktop.js',
  bundle: true,
  metafile: true,
  minify: true,
  legalComments: 'eof',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  target: 'chrome146'
});
await writeFile(new URL('../apps/desktop/generated/desktop-licenses.txt', import.meta.url),
  await bundleNotices(result.metafile, root));
