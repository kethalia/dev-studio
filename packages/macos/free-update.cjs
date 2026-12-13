const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');

async function writableStage(bundle) {
  try {
    const stat = await fs.lstat(bundle);
    if (!stat.isDirectory() || stat.uid !== process.getuid() || process.getuid() === 0 ||
        bundle.includes('/AppTranslocation/')) throw new Error();
    await fs.access(bundle, fs.constants.W_OK);
    return await fs.mkdtemp(path.join(path.dirname(bundle), '.dev-studio-update-'));
  } catch {
    throw new Error('Dev Studio needs a writable installation. Move it to your Applications folder or contact IT.');
  }
}

// The detached helper must have started successfully before closing any windows.
function startHelper(bundle, stage, hash, original, launch = spawn) {
  return new Promise((resolve, reject) => {
    const child = launch(path.join(bundle, 'Contents/MacOS/Dev Studio Updater'),
      [path.basename(stage), hash, original], { detached: true, cwd: '/', stdio: ['ignore', 'pipe', 'ignore'] });
    const timer = setTimeout(failed, 10000);
    function failed() {
      clearTimeout(timer);
      child.stdout.destroy();
      child.kill();
      reject(new Error('Couldn’t start the installer. Your app is unchanged. Contact IT if this continues.'));
    }
    child.once('error', failed);
    child.once('exit', failed);
    child.stdout.once('data', data => {
      if (data.toString().trim() !== 'ready') return failed();
      clearTimeout(timer);
      child.off('exit', failed);
      child.stdout.destroy();
      child.unref();
      resolve(child);
    });
  });
}

function freeInstaller(app, bundle, directory, hash, original, launch = startHelper) {
  let handedOff = false;
  function discard() {
    if (handedOff) return;
    try {
      require('node:fs').rmSync(directory, { recursive: true, force: true });
    } catch (error) {
      console.warn('Staged update cleanup failed', error.code);
    }
  }
  app.once('will-quit', discard);
  return async guard => {
    const child = await launch(bundle, directory, hash, original);
    try {
      guard();
    } catch (error) {
      child.kill();
      throw error;
    }
    handedOff = true;
    app.quit();
  };
}

module.exports = { writableStage, startHelper, freeInstaller };
