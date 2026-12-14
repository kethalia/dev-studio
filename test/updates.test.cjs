const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { generateKeyPairSync, sign, createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { downloadRelease, releaseStatus } = require('../packages/core/releases.cjs');
const { prepareUpdate, stageArchive, verifyBundle } = require('../packages/macos/self-update.cjs');
const { createUpdates, officialFeed } = require('../apps/desktop/updates.cjs');

const { signedBytes, verifyRelease } = require('../packages/core/update-signature.cjs');
const { freeInstaller, startHelper, writableStage } = require('../packages/macos/free-update.cjs');
const { signRelease } = require('../scripts/sign-release.cjs');
const { publicKey: key, privateKey } = generateKeyPairSync('ed25519');
const content = Buffer.from('archive fixture');
const manifest = {
  version: '1.0.1', downloadUrl: 'https://downloads.example.com/app.zip',
  sha256: createHash('sha256').update(content).digest('hex')
};
manifest.signature = sign(null, signedBytes(manifest), privateKey).toString('base64');
const candidate = releaseStatus('1.0.0', manifest);
async function temp(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ds-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return path.join(dir, 'archive.zip');
}

test('the published SHA-256 must match the complete download before any native work', async t => {
  for (const sha256 of ['a', null, [manifest.sha256], 'g'.repeat(64)]) {
    assert.throws(() => releaseStatus('1.0.0', { ...manifest, sha256 }), /SHA-256/);
  }
  const file = await temp(t);
  const bytes = [];
  await downloadRelease(candidate, file, (n, total) => bytes.push([n, total]), async url =>
    url === manifest.downloadUrl ? Response.redirect('https://cdn.example.com/asset') :
      new Response(content, { headers: { 'content-length': content.length } }));
  assert.deepEqual(await fs.readFile(file), content);
  assert.deepEqual(bytes, [[content.length, content.length]]);
  for (const [response, expected] of [
    [new Response('tampered'), /SHA-256/],
    [new Response(content, { headers: { 'content-length': 999999999 } }), /384 MB/],
    [new Response(content, { headers: { 'content-length': 200 } }), /SHA-256/],
    [Response.redirect('http://other.example.com/download'), /HTTPS/]
  ]) {
    const states = [];
    await assert.rejects(prepareUpdate({
      release: candidate, install: { key, team: 'ABC1234567' }, progress: event => states.push(event.state), request: async () => response
    }), expected);
    assert.ok(!states.includes('verifying'));
  }
});

test('macOS preflight checks publisher team, app version, architecture and Gatekeeper', async t => {
  const file = await temp(t);
  const calls = [];
  const run = async (command, args) => {
    calls.push([path.basename(command), args]);
    if (command.endsWith('ditto')) await fs.mkdir(path.join(args.at(-1), 'Dev Studio.app'), { recursive: true });
    if (args[0] === '-dv') return { stderr: 'CDHash=' + 'f'.repeat(40) + '\nTeamIdentifier=ABC1234567' };
    return { stdout: command.endsWith('/file') ? 'Mach-O 64-bit executable arm64' : '1.0.1\n' };
  };
  await verifyBundle(file, 'ABC1234567', '1.0.1', run);
  assert.deepEqual(calls.map(([cmd]) => cmd), ['ditto', 'codesign', 'codesign', 'PlistBuddy', 'file', 'spctl']);
  // codesign reads a requirement without a leading '=' as a file path.
  assert.equal(calls[2][1].at(-3), '-R');
  assert.match(calls[2][1].at(-2), /^=anchor apple generic/);
  assert.match(calls[2][1].join(' '), /com\.kethalia\.devstudio.*ABC1234567/);
  assert.ok(calls[4][1].at(-1).endsWith('Contents/MacOS/Dev Studio'));
  await assert.rejects(verifyBundle(file, 'ABC1234567', '1.0.2', run), /verify/);
  const adHoc = (cmd, args) => args[0] === '-dv' ?
    { stderr: 'CDHash=' + 'a'.repeat(40) + '\nSignature=adhoc\nTeamIdentifier=not set' } : run(cmd, args);
  const local = await verifyBundle(file, null, '1.0.1', adHoc);
  assert.equal(local.team, null);
  await assert.rejects(verifyBundle(file, 'ABC1234567', '1.0.1', adHoc), /verify/);
  await assert.rejects(verifyBundle(file, 'ABC1234568', '1.0.1', run), /verify/);
  for (const failed of ['codesign', 'spctl']) {
    await assert.rejects(verifyBundle(file, 'ABC1234567', '1.0.1', (command, args) => {
      if (command.endsWith(failed)) throw new Error('Rejected');
      return run(command, args);
    }), /verify/);
  }
});

test('the native updater gets the verified bytes over a one-use loopback feed', async t => {
  const file = await temp(t);
  await fs.writeFile(file, content);
  const updater = new EventEmitter();
  let url, failure;
  updater.setFeedURL = options => { url = options.url; };
  updater.checkForUpdates = async () => {
    try {
      assert.equal(new URL(url).hostname, '127.0.0.1');
      assert.equal((await fetch(new URL('/', url))).status, 404);
      const feed = await (await fetch(url)).json();
      assert.equal(feed.name, manifest.version);
      assert.equal(feed.url, url + '/update.zip');
      assert.deepEqual(Buffer.from(await (await fetch(feed.url)).arrayBuffer()), content);
      updater.emit('update-downloaded');
    } catch (error) {
      failure = error;
      updater.emit('error', error);
    }
  };
  await stageArchive(updater, file, manifest.version).catch(error => { throw failure ?? error; });
  await assert.rejects(fs.stat(file), { code: 'ENOENT' });
  assert.equal(updater.listenerCount('error'), 0);
  await assert.rejects(fetch(url));
  await fs.writeFile(file, content);
  updater.checkForUpdates = () => updater.emit('error', new Error('bad signature'));
  await assert.rejects(stageArchive(updater, file, manifest.version), /macOS/);
  assert.equal(updater.listenerCount('update-downloaded'), 0);
});

function controller(preference, options = {}) {
  const updater = new EventEmitter();
  updater.quitAndInstall = () => { updater.restarted = true; };
  return createUpdates({
    installed: '1.0.0', preference, install: { key, team: 'ABC1234567' }, managed: () => false, busy: () => false,
    updater, publish() {}, notify() {}, check: async () => candidate, ...options
  });
}

test('signed releases default to GitHub and preserve opt-out across launches', async t => {
  const preference = await temp(t);
  const updates = controller(preference);
  await updates.start();
  assert.equal(updates.read().feed, officialFeed);
  await updates.refresh('');
  const next = controller(preference);
  await next.start();
  assert.equal(next.read().state, 'disabled');
  await assert.rejects(next.refresh('file:///tmp/bad'), /HTTPS/);
  assert.equal((await next.refresh('https://work.example.org/releases')).state, 'available');
});

test('managed, keyless, unsigned and non-newer releases cannot install', async t => {
  for (const [expected, options] of [
    ['managed', { managed: () => true, check: () => assert.fail('Unexpected request') }],
    ['blocked', { install: null }],
    ['blocked', { check: async () => ({ ...candidate, signature: undefined }) }],
    ['blocked', { check: async () => ({ ...candidate, sha256: undefined }) }],
    ['current', { check: async () => releaseStatus('1.0.2', manifest) }]
  ]) {
    const updates = controller(await temp(t), options);
    const result = await updates.refresh(officialFeed);
    assert.equal(result.state, expected);
    await assert.rejects(updates.download(), /No update/);
    await assert.rejects(updates.restart(), /not ready/);
  }
});

test('retry, progress, race protection and explicit restart after staging', async t => {
  const updater = new EventEmitter();
  let restartCount = 0;
  updater.quitAndInstall = () => { restartCount++; };
  const gate = Promise.withResolvers();
  let busy = true;
  let attempt = 0;
  const updates = controller(await temp(t), {
    updater, busy: () => busy,
    prepare: async ({ progress }) => {
      if (!attempt++) throw new Error('Temporary error');
      progress({ state: 'verifying' });
      await gate.promise;
      return () => updater.quitAndInstall();
    }
  });
  await updates.refresh(officialFeed);
  assert.equal((await updates.download()).state, 'failed');
  const staged = updates.download();
  assert.equal((await updates.refresh('')).state, 'verifying');
  await assert.rejects(updates.download(), /No update/);
  await assert.rejects(updates.restart(), /not ready/);
  gate.resolve();
  assert.equal((await staged).state, 'ready');
  assert.equal((await updates.refresh()).state, 'ready');
  await assert.rejects(updates.restart(), /Wait/);
  assert.equal(restartCount, 0);
  busy = false;
  await updates.restart();
  assert.equal(restartCount, 1);
  await assert.rejects(updates.restart(), /not ready/);
  updater.emit('error', new Error('could not restart'));
  assert.equal(updates.read().state, 'ready');
});

test('Ed25519 binds the destination, version and digest before download on every feed', async t => {
  const other = generateKeyPairSync('ed25519');
  assert.equal(verifyRelease(candidate, key), true);
  assert.equal(verifyRelease(candidate, other.publicKey), false);
  for (const change of [
    { version: '2.0.0' }, { sha256: '0'.repeat(64) }, { downloadUrl: 'https://other.example.com/file' },
    { signature: '' }, { signature: candidate.signature + '\n' },
    { signature: sign(null, signedBytes(candidate), other.privateKey).toString('base64') }
  ]) {
    const changed = { ...candidate, ...change };
    const updates = controller(await temp(t), { install: { key, team: null }, check: async () => changed });
    assert.equal((await updates.refresh('https://custom.example.com/feed')).state, 'blocked');
    await assert.rejects(updates.download(), /No update/);
    await assert.rejects(prepareUpdate({
      release: changed, install: { key }, request: () => assert.fail('Unexpected download')
    }), /signature/);
  }
});

test('release signing checks the key embedded in the actual bundle and matches the sidecar', async t => {
  const directory = path.dirname(await temp(t));
  const embedded = path.join(directory, 'expanded/Dev Studio.app/Contents/Resources/update-key.txt');
  await fs.mkdir(path.dirname(embedded), { recursive: true });
  await fs.writeFile(embedded, key.export({ type: 'spki', format: 'der' }).toString('base64'));
  await fs.writeFile(path.join(directory, 'Dev-Studio-arm64.zip'), content);
  const env = {
    VERSION: '1.0.1', GITHUB_REPOSITORY: 'kethalia/dev-studio', GITHUB_SERVER_URL: 'https://github.com',
    DEV_STUDIO_UPDATE_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64')
  };
  await assert.rejects(signRelease(directory, { ...env, DEV_STUDIO_UPDATE_PRIVATE_KEY: '' }), /Missing/);
  const other = generateKeyPairSync('ed25519');
  await assert.rejects(signRelease(directory, { ...env,
    DEV_STUDIO_UPDATE_PRIVATE_KEY: other.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64')
  }), /does not match/);
  await signRelease(directory, env);
  const feed = JSON.parse(await fs.readFile(path.join(directory, 'release.json')));
  const sidecar = await fs.readFile(path.join(directory, 'Dev-Studio-arm64.zip.sha256'), 'utf8');
  assert.equal(sidecar, manifest.sha256 + '  Dev-Studio-arm64.zip\n');
  assert.equal(verifyRelease(releaseStatus('1.0.0', feed), key), true);
  assert.equal(feed.downloadUrl, 'https://github.com/kethalia/dev-studio/releases/download/v1.0.1/Dev-Studio-arm64.zip');
});

test('free installs need an explicit restart and never call Squirrel', async t => {
  const app = new EventEmitter();
  let quit = false;
  let killed = false;
  app.quit = () => { quit = true; app.emit('will-quit'); };
  const dir = path.dirname(await temp(t));
  const original = path.join(dir, 'Dev Studio.app');
  await fs.mkdir(original);
  const stage = path.join(dir, 'staged');
  await fs.mkdir(stage);
  let managed = false;
  const updates = controller(await temp(t), {
    install: { key, team: null }, managed: () => managed,
    prepare: async () => freeInstaller(app, original, stage, 'new', 'old', async () => {
      managed = true;
      return { kill() { killed = true; } };
    })
  });
  assert.equal((await updates.refresh(officialFeed)).installOnQuit, false);
  assert.equal((await updates.download()).state, 'ready');
  assert.equal(quit, false);
  await updates.restart();
  assert.ok(killed && !quit);
  assert.match(updates.read().message, /IT/);
  app.emit('will-quit');
  await assert.rejects(fs.stat(stage), { code: 'ENOENT' });
  assert.ok((await fs.stat(original)).isDirectory());
  const link = path.join(dir, 'linked.app');
  await fs.symlink(original, link);
  await assert.rejects(writableStage(link), /writable/);
});

test('free installer waits for the helper handshake and hands off only on success', async t => {
  const app = new EventEmitter();
  const directory = path.dirname(await temp(t));
  const bundle = path.join(directory, 'Dev Studio.app');
  let quit = false;
  app.quit = () => { quit = true; app.emit('will-quit'); };
  const restart = freeInstaller(app, bundle, directory, 'new', 'old', async () => ({ kill() {} }));
  assert.equal(quit, false);
  await restart(() => {});
  assert.equal(quit, true);
  assert.ok((await fs.stat(directory)).isDirectory());
  const launch = (executable, args) => {
    assert.equal(executable, path.join(bundle, 'Contents/MacOS/Dev Studio Updater'));
    assert.deepEqual(args, [path.basename(directory), 'new', 'old']);
    return require('node:child_process').spawn(process.execPath, ['-e', 'process.exit(1)']);
  };
  await assert.rejects(startHelper(bundle, directory, 'new', 'old', launch), /installer/);
});

test('Mac installer refuses a substituted app, swaps signed copies and can restore the old one',
  { skip: process.platform !== 'darwin' }, async t => {
    const run = require('node:util').promisify(require('node:child_process').execFile);
    const dir = path.dirname(await temp(t));
    const helper = path.join(dir, 'test-swap');
    await run('/usr/bin/xcrun', ['clang', '-fobjc-arc', '-framework', 'AppKit', '-framework', 'Security',
      path.join(__dirname, 'mac-swap.m'), '-o', helper]);
    const bundles = [];
    const hashes = [];
    for (const version of ['1.0.0', '1.0.1']) {
      const bundle = path.join(dir, version, 'Dev Studio.app');
      const contents = path.join(bundle, 'Contents');
      await fs.mkdir(path.join(contents, 'MacOS'), { recursive: true });
      await fs.writeFile(path.join(contents, 'Info.plist'), `<plist version="1.0"><dict>
        <key>CFBundleExecutable</key><string>Dev Studio</string>
        <key>CFBundleIdentifier</key><string>com.kethalia.devstudio</string>
        <key>CFBundleShortVersionString</key><string>${version}</string>
        <key>CFBundlePackageType</key><string>APPL</string></dict></plist>`);
      await fs.copyFile(helper, path.join(contents, 'MacOS/Dev Studio'));
      await run('/usr/bin/codesign', ['--force', '--sign', '-', bundle]);
      const { stderr } = await run('/usr/bin/codesign', ['-dv', '--verbose=4', bundle]);
      bundles.push(bundle);
      hashes.push(stderr.match(/^CDHash=([a-f0-9]{40})$/m)[1]);
    }
    if (process.arch === 'arm64') {
      const archive = path.join(dir, 'release.zip');
      await run('/usr/bin/ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', bundles[1], archive]);
      const verified = await verifyBundle(archive, null, '1.0.1');
      assert.equal(verified.hash, hashes[1]);
    }
    assert.notEqual(hashes[0], hashes[1]);
    await run(helper, [...bundles, ...hashes]);
  });

test('free download stages beside the installed app, pins the next key and cleans up on normal quit',
  { skip: process.getuid?.() === 0 }, async t => {
    const dir = path.dirname(await temp(t));
    const bundle = path.join(dir, 'Dev Studio.app');
    await fs.mkdir(bundle);
    const app = new EventEmitter();
    let embedded = generateKeyPairSync('ed25519').publicKey;
    const run = async (command, args) => {
      if (command.endsWith('/ditto')) {
        const resources = path.join(args.at(-1), 'Dev Studio.app/Contents/Resources');
        await fs.mkdir(resources, { recursive: true });
        await fs.writeFile(path.join(resources, 'update-key.txt'), embedded.export({ type: 'spki', format: 'der' }).toString('base64'));
      }
      if (args[0] === '-dv') return { stderr: 'CDHash=' + 'f'.repeat(40) + '\nSignature=adhoc' };
      return { stdout: command.endsWith('/file') ? 'Mach-O arm64' : manifest.version };
    };
    const prepare = () => prepareUpdate({
      release: candidate, install: { app, bundle, key, team: null, hash: 'a'.repeat(40) },
      request: async () => new Response(content), run, managed: () => false, progress() {}
    });
    await assert.rejects(prepare(), /different update key/);
    assert.deepEqual(await fs.readdir(dir), ['Dev Studio.app']);
    embedded = key;
    assert.equal(typeof await prepare(), 'function');
    const stage = (await fs.readdir(dir)).find(name => name.startsWith('.dev-studio-update-'));
    assert.deepEqual(await fs.readdir(path.join(dir, stage)), ['expanded']);
    app.emit('will-quit');
    assert.deepEqual(await fs.readdir(dir), ['Dev Studio.app']);
  });
