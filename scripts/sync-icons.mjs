import { copyFile, mkdir, writeFile } from 'node:fs/promises';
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

// PNG-backed ICNS entries work on Apple silicon and can be generated off-Mac.
if (process.argv.includes('--app')) {
  const chunk = (id, data) => {
    const header = Buffer.alloc(8);
    header.write(id, 'ascii');
    header.writeUInt32BE(data.length + 8, 4);
    return Buffer.concat([header, data]);
  };
  const rendered = new Map();
  const entries = [
    ['icp4', 16], ['icp5', 32], ['icp6', 64], ['ic07', 128], ['ic08', 256],
    ['ic09', 512], ['ic10', 1024], ['ic11', 32], ['ic12', 64], ['ic13', 256], ['ic14', 512]
  ];
  const images = entries.map(([type, size]) => {
    if (!rendered.has(size)) {
      rendered.set(size, execFileSync('inkscape', [path.join(destination, 'daybook.svg'),
        '--export-width=' + size, '--export-type=png', '--export-filename=-']));
    }
    return chunk(type, rendered.get(size));
  });
  await writeFile(path.join(destination, 'daybook.icns'), chunk('icns', Buffer.concat(images)));
}
