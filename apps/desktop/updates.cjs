const fs = require('node:fs/promises');
const { checkRelease, httpsUrl } = require('../../packages/core/releases.cjs');
const { verifyRelease } = require('../../packages/core/update-signature.cjs');
const { prepareUpdate } = require('../../packages/macos/self-update.cjs');

const officialFeed = 'https://github.com/kethalia/dev-studio/releases/latest/download/release.json';

function updateError(error) {
  if (error.code === 'ENOSPC') return 'Free up some disk space and try again.';
  if (error.name === 'TimeoutError' || error instanceof TypeError || error.message === 'terminated') {
    return 'Couldn’t reach the update server. Check your connection and try again.';
  }
  return error.message;
}

function createUpdates({ installed, preference, install, managed, busy, updater, publish, notify,
  check = checkRelease, prepare = prepareUpdate }) {
  let release = { installed, feed: '', state: 'disabled', officialFeed };
  let lastNotification;
  let locked = false;
  let apply;

  function set(state) {
    release = { installed, feed: release.feed, officialFeed, ...state };
    publish(release);
    return release;
  }

  function policy() {
    if (managed()) return set({ state: 'managed' });
    return null;
  }

  async function refresh(value) {
    if (locked || ['ready', 'restarting'].includes(release.state)) return release;
    if (policy()) return release;
    locked = true;
    try {
      if (value !== undefined) {
        const feed = value === '' ? '' : httpsUrl(value);
        await fs.writeFile(preference + '.tmp', JSON.stringify(feed), { mode: 0o600 });
        await fs.rename(preference + '.tmp', preference);
        release.feed = feed;
      }
      if (!release.feed) return set({ state: 'disabled' });
      set({ state: 'checking' });
      let result;
      try {
        result = await check(release.feed, installed);
      } catch (error) {
        return set({ state: 'error', message: updateError(error) });
      }
      if (policy()) return release;
      const reason = !install ? 'This copy can’t install updates. Install a release with a trusted update key.' :
        !verifyRelease(result, install.key) ? 'Couldn’t verify the publisher’s signature. Check your release feed.' : '';
      const state = reason ? 'blocked' : result.available ? 'available' : 'current';
      set({ ...result, state, available: state === 'available', message: reason, installOnQuit: Boolean(install?.team),
        checkedAt: new Date().toISOString() });
      if (state === 'available' && lastNotification !== result.version) {
        lastNotification = result.version;
        notify(result.version);
      }
      return release;
    } finally {
      locked = false;
    }
  }

  async function download() {
    if (locked || !['available', 'failed'].includes(release.state)) throw new Error('No update is ready to download.');
    if (policy()) return release;
    locked = true;
    const candidate = { ...release, message: '' };
    set({ ...candidate, state: 'downloading', received: 0 });
    try {
      apply = await prepare({ updater, release: candidate, install, managed,
        progress: progress => set({ ...candidate, ...progress }) });
      return set({ ...candidate, state: 'ready' });
    } catch (error) {
      if (policy()) return release;
      return set({ ...candidate, state: 'failed', message: updateError(error) });
    } finally {
      locked = false;
    }
  }

  function guardRestart() {
    if (managed()) throw new Error('Contact IT to finish updating Dev Studio.');
    if (busy()) throw new Error('Wait for project, software and Terminal changes to finish before restarting.');
  }

  async function restart() {
    if (locked || release.state !== 'ready') throw new Error('The update is not ready.');
    guardRestart();
    set({ ...release, state: 'restarting', message: '' });
    try {
      await apply(guardRestart);
    } catch (error) {
      set({ ...release, state: 'ready', message: updateError(error) });
    }
  }

  function restartFailed() {
    if (release.state === 'restarting') {
      set({ ...release, state: 'ready', message: 'macOS couldn’t restart Dev Studio. Try again or contact IT.' });
    }
  }

  // Electron may report native installer errors after the staging listeners have detached.
  updater?.on('error', restartFailed);

  async function start() {
    if (policy()) return release;
    try {
      const feed = JSON.parse(await fs.readFile(preference, 'utf8'));
      release.feed = feed === '' ? '' : httpsUrl(feed);
    } catch (error) {
      if (error.code !== 'ENOENT') return set({ state: 'error', message: 'Couldn’t read the saved feed. Choose a feed below.' });
      if (install) release.feed = officialFeed;
    }
    void refresh();
  }

  return { start, refresh, download, restart, read: () => release };
}

module.exports = { createUpdates, officialFeed };
