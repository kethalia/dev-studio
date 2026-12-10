import { copyFile, mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const source = path.dirname(require.resolve('lucide-static/package.json'));
const destination = fileURLToPath(new URL('../apps/desktop/icons/', import.meta.url));
await mkdir(destination, { recursive: true });
await Promise.all([
  copyFile(path.join(source, 'LICENSE'), path.join(destination, 'LICENSE')),
  copyFile(path.join(source, 'icons', 'square-terminal.svg'), path.join(destination, 'square-terminal.svg'))
]);

if (process.argv.includes('--tray')) {
  for (const [size, scale] of [[18, ''], [36, '@2x']]) {
    execFileSync('inkscape', [path.join(destination, 'square-terminal.svg'), '--export-width=' + size,
      '--export-height=' + size, '--export-background-opacity=0',
      '--export-filename=' + path.join(destination, 'trayTemplate' + scale + '.png')], { stdio: 'inherit' });
  }
}
