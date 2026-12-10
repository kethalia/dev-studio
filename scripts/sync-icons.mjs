import { copyFile, mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const source = path.dirname(require.resolve('lucide-static/package.json'));
const destination = fileURLToPath(new URL('../apps/desktop/icons/', import.meta.url));
const icons = [
  'arrow-down-to-line', 'bell', 'chevron-right', 'chevrons-up-down', 'external-link',
  'folders', 'git-branch', 'laptop', 'layout-grid', 'plus', 'refresh-cw', 'search', 'settings',
  'square-terminal', 'terminal', 'wrench', 'x'
];

await mkdir(destination, { recursive: true });
await Promise.all([
  copyFile(path.join(source, 'LICENSE'), path.join(destination, 'LICENSE')),
  ...icons.map(icon => copyFile(path.join(source, 'icons', icon + '.svg'), path.join(destination, icon + '.svg')))
]);

if (process.argv.includes('--tray')) {
  for (const [size, scale] of [[18, ''], [36, '@2x']]) {
    execFileSync('inkscape', [path.join(destination, 'square-terminal.svg'), '--export-width=' + size,
      '--export-height=' + size, '--export-background-opacity=0',
      '--export-filename=' + path.join(destination, 'trayTemplate' + scale + '.png')], { stdio: 'inherit' });
  }
}
