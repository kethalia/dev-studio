import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { publicKey } from '../packages/core/update-signature.cjs';
import { packager } from '@electron/packager';

const metadata = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const distribution = process.env.DEV_STUDIO_DISTRIBUTION === '1';
const updateKey = process.env.DEV_STUDIO_UPDATE_PUBLIC_KEY?.trim();
if (distribution || process.env.DEV_STUDIO_RELEASE === '1' || updateKey) {
  publicKey(updateKey);
  if (process.platform !== 'darwin') throw new Error('Release packaging requires a Mac.');
}

async function addUpdater({ buildPath }) {
  const resources = path.dirname(buildPath);
  writeFileSync(path.join(resources, 'update-key.txt'), updateKey);
  if (distribution) return;
  const helper = path.resolve(resources, '../MacOS/Dev Studio Updater');
  execFileSync('/usr/bin/xcrun', ['clang', '-arch', 'arm64', '-mmacosx-version-min=12.0', '-fobjc-arc',
    '-O2', '-framework', 'AppKit', '-framework', 'Security', 'packages/macos/install-update.m', '-o', helper],
  { stdio: 'inherit' });
  execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', helper], { stdio: 'inherit' });
}

const { MAC_SIGNING_IDENTITY: identity, APPLE_ID: appleId,
  APPLE_APP_SPECIFIC_PASSWORD: appleIdPassword, APPLE_TEAM_ID: teamId } = process.env;
if (distribution && (process.platform !== 'darwin' || !/^[A-Z0-9]{10}$/.test(teamId ?? '') ||
    !identity?.startsWith('Developer ID Application: ') || !identity.endsWith('(' + teamId + ')') ||
    !appleId || !appleIdPassword)) {
  throw new Error('Distribution requires macOS, a Developer ID Application identity and Apple notarization credentials.');
}

const targets = await packager({
  ...(distribution && {
    osxSign: {
      identity, continueOnError: false, preAutoEntitlements: false,
      optionsForFile: () => ({ hardenedRuntime: true, entitlements: ['com.apple.security.cs.allow-jit'] })
    },
    osxNotarize: { appleId, appleIdPassword, teamId }
  }),
  afterCopy: updateKey ? [addUpdater] : [],
  dir: '.',
  name: metadata.productName,
  appBundleId: 'com.kethalia.devstudio',
  icon: 'apps/desktop/icons/daybook.icns',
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
    if (distribution) {
      const requirement = 'anchor apple generic and identifier "com.kethalia.devstudio" and ' +
        'certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = "' + teamId + '"';
      execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', '--test-requirement=' + requirement, bundle]);
      execFileSync('/usr/bin/xcrun', ['stapler', 'validate', bundle], { stdio: 'inherit' });
      execFileSync('/usr/sbin/spctl', ['--assess', '--type', 'execute', '--verbose=2', bundle], { stdio: 'inherit' });
      continue;
    }
    execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', bundle], { stdio: 'inherit' });
    execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle], { stdio: 'inherit' });
  }
}
