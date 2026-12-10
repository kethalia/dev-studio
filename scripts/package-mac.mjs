import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { packager } from '@electron/packager';

const metadata = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const targets = await packager({
  dir: '.',
  name: metadata.productName,
  appBundleId: 'com.kethalia.devstudio',
  platform: 'darwin',
  arch: 'arm64',
  out: 'dist',
  overwrite: true,
  ignore: /^\/(dist|test|\.agents|skills-lock\.json)(\/|$)/,
  electronVersion: metadata.devDependencies.electron
});

if (process.platform === 'darwin') {
  for (const target of targets) {
    const bundle = path.join(target, metadata.productName + '.app');
    execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', bundle], { stdio: 'inherit' });
    execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle], { stdio: 'inherit' });
  }
}
