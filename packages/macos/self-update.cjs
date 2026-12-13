const { randomBytes } = require('node:crypto');
const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { publicKey, verifyRelease } = require('../core/update-signature.cjs');
const { writableStage, freeInstaller } = require('./free-update.cjs');
const { downloadRelease } = require('../core/releases.cjs');

const exec = promisify(execFile);
const developerID = 'anchor apple generic and identifier "com.kethalia.devstudio" and ' +
  'certificate leaf[field.1.2.840.113635.100.6.1.13] exists';

async function codeInfo(bundle, run = exec) {
  const { stderr } = await run('/usr/bin/codesign', ['-dv', '--verbose=4', bundle], { timeout: 30000 });
  const hash = stderr.match(/^CDHash=([a-f0-9]{40})$/m)?.[1];
  if (!hash) throw new Error('Missing app code hash.');
  if (/^Signature=adhoc$/m.test(stderr)) return { hash, team: null };
  const team = stderr.match(/^TeamIdentifier=([A-Z0-9]{10})$/m)?.[1];
  if (!team) throw new Error('Unknown signing identity.');
  return { hash, team };
}

async function installation(app) {
  if (process.platform !== 'darwin' || process.arch !== 'arm64' || !app.isPackaged) return null;
  const bundle = path.resolve(app.getPath('exe'), '../../..');
  try {
    const key = publicKey(await fs.readFile(path.join(bundle, 'Contents/Resources/update-key.txt'), 'utf8'));
    const { hash, team } = await codeInfo(bundle);
    const rule = team ? developerID : 'identifier "com.kethalia.devstudio"';
    await exec('/usr/bin/codesign', ['--verify', '--strict', '--test-requirement=' + rule, bundle], { timeout: 30000 });
    return { key, hash, team, bundle, app };
  } catch {
    // Missing keys, damaged signatures and unsupported identity types never enable installation.
    return null;
  }
}

async function verifyBundle(file, team, version, run = exec) {
  const extracted = path.join(path.dirname(file), 'expanded');
  const bundle = path.join(extracted, 'Dev Studio.app');
  const options = { timeout: 120000 };
  try {
    await run('/usr/bin/ditto', ['-x', '-k', file, extracted], options);
    const entries = await fs.readdir(extracted, { withFileTypes: true });
    if (entries.length !== 1 || !entries[0].isDirectory() || entries[0].name !== 'Dev Studio.app') throw new Error();
    const info = await codeInfo(bundle, run);
    if (team && team !== info.team) throw new Error();
    const requirement = info.team ? developerID + ' and certificate leaf[subject.OU] = "' + info.team + '"' :
      'identifier "com.kethalia.devstudio"';
    await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', '--test-requirement=' + requirement, bundle], options);
    const { stdout } = await run('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleShortVersionString',
      path.join(bundle, 'Contents', 'Info.plist')], options);
    if (stdout.trim() !== version) throw new Error();
    const binary = path.join(bundle, 'Contents/MacOS/Dev Studio');
    const { stdout: architecture } = await run('/usr/bin/file', ['-b', binary], options);
    if (!/\barm64\b/.test(architecture)) throw new Error();
    if (info.team) await run('/usr/sbin/spctl', ['--assess', '--type', 'execute', bundle], options);
    return { bundle, ...info };
  } catch {
    throw new Error('Couldn’t verify this Mac release, its version or its publisher. Check with your administrator.');
  }
}

// Squirrel.Mac takes a feed URL. Expose only the checked bytes, never a second remote download.
async function stageArchive(updater, file, version) {
  const archive = await fs.open(file, 'r');
  const token = '/' + randomBytes(32).toString('hex');
  let base;
  const server = http.createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    if (request.method === 'GET' && request.url === token) {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ url: base + '/update.zip', name: version }));
    } else if (request.method === 'GET' && request.url === token + '/update.zip') {
      response.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': size });
      const stream = archive.createReadStream({ start: 0, autoClose: false });
      stream.on('error', () => response.destroy()).pipe(response);
      response.on('close', () => stream.destroy());
    } else {
      response.writeHead(404).end();
    }
  });
  let size;
  try {
    size = (await archive.stat()).size;
    await fs.unlink(file);
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    base = 'http://127.0.0.1:' + server.address().port + token;
    await new Promise((resolve, reject) => {
      const finish = error => {
        clearTimeout(timeout);
        updater.off('update-downloaded', ready);
        updater.off('update-not-available', failed);
        updater.off('error', failed);
        if (error) reject(error);
        else resolve();
      };
      const ready = () => finish();
      const failed = () => finish(new Error('macOS couldn’t prepare the update. Check that Dev Studio is in Applications or contact IT.'));
      const timeout = setTimeout(failed, 180000);
      updater.once('update-downloaded', ready);
      updater.once('update-not-available', failed);
      updater.once('error', failed);
      try {
        updater.setFeedURL({ url: base, serverType: 'default' });
        updater.checkForUpdates();
      } catch {
        failed();
      }
    });
  } finally {
    server.close();
    server.closeAllConnections();
    await archive.close();
  }
}

async function prepareUpdate({ updater, release, install, progress, request = fetch, managed, run = exec }) {
  if (!verifyRelease(release, install?.key)) throw new Error('The update signature could not be verified.');
  const { team, bundle, key, app, hash } = install;
  const directory = team ? await fs.mkdtemp(path.join(os.tmpdir(), 'dev-studio-update-')) : await writableStage(bundle);
  const file = path.join(directory, 'release.zip');
  const interrupted = () => {
    try {
      require('node:fs').rmSync(directory, { recursive: true, force: true });
    } catch (error) {
      console.warn('Interrupted update cleanup failed', error.code);
    }
  };
  app?.once('will-quit', interrupted);
  let staged = false;
  try {
    await downloadRelease(release, file, (received, total) => progress({ state: 'downloading', received, total }), request);
    progress({ state: 'verifying' });
    const next = await verifyBundle(file, team, release.version, run);
    const nextKey = publicKey(await fs.readFile(path.join(next.bundle, 'Contents/Resources/update-key.txt'), 'utf8'));
    if (!key.equals(nextKey)) throw new Error('The new app uses a different update key. Nothing was installed.');
    if (managed()) throw new Error('This Mac is managed by IT.');
    if (team) {
      await stageArchive(updater, file, release.version);
      return () => updater.quitAndInstall();
    }
    await fs.unlink(file);
    const restart = freeInstaller(app, bundle, directory, next.hash, hash);
    staged = true;
    return restart;
  } finally {
    app?.off('will-quit', interrupted);
    if (!staged) await fs.rm(directory, { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = { installation, prepareUpdate, stageArchive, verifyBundle };
