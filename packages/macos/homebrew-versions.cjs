const fs = require('node:fs/promises');
const path = require('node:path');
const { run: runShell } = require('./zsh.cjs');
const { compareVersions, versionParts } = require('../core/versions.cjs');

const tap = 'dev-studio/local-versions';
const formulaName = /^[a-z][a-z0-9-]*(?:@\d+(?:\.\d+){0,2})?(?:@\d+(?:\.\d+){0,2})?$/;
const exact = /^\d{1,4}\.\d{1,4}(?:\.\d{1,4})?$/;

function brew(...args) {
  return runShell('HOMEBREW_NO_AUTO_UPDATE=1 HOMEBREW_NO_INSTALL_CLEANUP=1 brew "$@"', args, 1_800_000);
}

async function formulaInfo(run, name) {
  const output = await run('info', '--formula', '--json=v2', name);
  return JSON.parse(output).formulae?.[0];
}

function managedName(base, formula) {
  const allowed = typeof base === 'string' ? formula === base || formula.startsWith(base + '@') :
    base.test(formula) || base.test(formula.slice(0, formula.lastIndexOf('@')));
  return formulaName.test(formula) && allowed;
}

async function formulaFor(run, base, version) {
  const candidates = [base];
  if (base === 'python') candidates.unshift('python@' + version.split('.').slice(0, 2).join('.'));
  for (const formula of candidates) {
    const info = await formulaInfo(run, formula).catch(() => null);
    if (!info) continue;
    const installed = info.installed ?? [];
    if ((!installed.length && info.versions?.stable === version) ||
        (installed.length === 1 && installed[0].version === version) ||
        (info.versions?.stable === version && !installed.some(keg => compareVersions(keg.version, version) > 0))) {
      return formula;
    }
  }

  const core = 'homebrew/core';
  const taps = (await run('tap')).trim().split('\n');
  if (!taps.includes(core)) await run('tap', '--force', core);
  if (!taps.includes(tap)) await run('tap-new', '--no-git', tap);
  const tapPath = (await run('--repository', tap)).trim();
  if (!path.isAbsolute(tapPath)) throw new Error('Homebrew did not report a local versions tap.');
  const file = path.join(tapPath, 'Formula', base + '@' + version + '.rb');
  if (!(await fs.stat(file).catch(() => null))?.isFile()) {
    await run('extract', '--version=' + version, 'homebrew/core/' + base, tap);
  }
  const extracted = tap + '/' + base + '@' + version;
  if (await run('command', 'trust').then(() => true, () => false)) {
    await run('trust', '--formula', extracted);
  }
  const info = await formulaInfo(run, extracted);
  if (info?.versions?.stable !== version) throw new Error('Homebrew did not find an exact recipe for version ' + version + '.');
  return extracted;
}

async function pythonLink(prefix, current, target) {
  const link = path.join(prefix, 'bin', 'python3');
  const original = current && path.join(prefix, 'opt', current, 'libexec', 'bin', 'python3');
  const installed = path.join(prefix, 'opt', target, 'libexec', 'bin', 'python3');
  let removed = false;
  let created = false;
  return {
    async beforeLink() {
      if (original && await fs.readlink(link).catch(() => null) === original) {
        await fs.unlink(link);
        removed = true;
      }
    },
    async afterLink() {
      if (await fs.lstat(link).catch(() => null)) return;
      if (!(await fs.stat(installed).catch(() => null))?.isFile()) return;
      await fs.symlink(installed, link);
      created = true;
    },
    async beforeRollback() {
      if (created && await fs.readlink(link).catch(() => null) === installed) await fs.unlink(link);
    },
    async afterRollback() {
      if (removed && !(await fs.lstat(link).catch(() => null))) await fs.symlink(original, link);
    }
  };
}

async function switchFormula({ base, current, version, activeVersion, prefix, verify }, run = brew) {
  if (!formulaName.test(base) || (current && !formulaName.test(current))) throw new Error('Invalid Homebrew formula.');
  const info = version === 'latest' ? await formulaInfo(run, base) : null;
  const wanted = info?.versions?.stable ?? version;
  if (!exact.test(wanted)) throw new Error('Choose a numbered release supported by Homebrew.');
  if (versionParts(activeVersion) && compareVersions(activeVersion, wanted) === 0) return;

  const target = await formulaFor(run, base, wanted);
  const targetName = target.split('/').at(-1);
  const targetInfo = await formulaInfo(run, target);
  const sameFormula = current === targetName;
  if (sameFormula && targetInfo.installed?.length) {
    // Homebrew links the newest keg for a formula. Use a versioned extraction to select an older one.
    if (targetInfo.versions?.stable !== wanted) {
      throw new Error('Homebrew already has another linked release for this formula. Select a different release or use its original version manager.');
    }
    await run('upgrade', '--formula', target);
    await verify(wanted);
    return;
  }
  const installed = targetInfo.installed?.some(keg => keg.version === wanted);
  const python = base === 'python' && path.isAbsolute(prefix ?? '') ? await pythonLink(prefix, current, targetName) : null;
  let unlinked = false;
  try {
    if (!installed) {
      try {
        await run('install', '--formula', target);
      } catch (error) {
        // Homebrew can install the keg but report a link conflict with the currently active version.
        const staged = await formulaInfo(run, target).catch(() => null);
        if (!staged?.installed?.some(keg => keg.version === wanted)) throw error;
      }
    }
    if (current) {
      await run('unlink', '--formula', current);
      unlinked = true;
    }
    await python?.beforeLink();
    await run('link', '--formula', '--force', target);
    await python?.afterLink();
    await verify(wanted);
  } catch (error) {
    await python?.beforeRollback();
    if (unlinked) {
      try {
        await run('unlink', '--formula', target);
        await run('link', '--formula', '--force', current);
        await python?.afterRollback();
      } catch {
        throw new Error('Homebrew could not restore the previous link. Your previous version is still installed as ' + current + '.');
      }
    } else if (!current && !targetInfo.linked_keg) {
      await run('unlink', '--formula', target).catch(() => {});
    }
    throw error;
  }
}

module.exports = { brew, managedName, switchFormula };
