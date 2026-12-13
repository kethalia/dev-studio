const { createHash, createPrivateKey, sign } = require('node:crypto');
const { createReadStream, readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { publicKey, signedBytes, verifyRelease } = require('../packages/core/update-signature.cjs');
const { releaseStatus } = require('../packages/core/releases.cjs');

async function signRelease(directory, env) {
  const filename = 'Dev-Studio-arm64.zip';
  const file = path.join(directory, filename);
  const embedded = readFileSync(path.join(directory, 'expanded/Dev Studio.app/Contents/Resources/update-key.txt'), 'utf8');
  const key = publicKey(embedded);
  const secret = env.DEV_STUDIO_UPDATE_PRIVATE_KEY;
  if (!secret) throw new Error('Missing DEV_STUDIO_UPDATE_PRIVATE_KEY.');
  const privateKey = createPrivateKey({ key: Buffer.from(secret, 'base64'), format: 'der', type: 'pkcs8' });
  if (privateKey.asymmetricKeyType !== 'ed25519') throw new Error('Expected an Ed25519 private key.');
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  const sha256 = hash.digest('hex');
  const { version, downloadUrl } = releaseStatus('0.0.0', {
    version: env.VERSION,
    downloadUrl: env.GITHUB_SERVER_URL + '/' + env.GITHUB_REPOSITORY + '/releases/download/v' + env.VERSION + '/' + filename
  });
  const manifest = { version, downloadUrl, sha256 };
  manifest.signature = sign(null, signedBytes(manifest), privateKey).toString('base64');
  if (!verifyRelease(manifest, key)) throw new Error('The signing key does not match the public key in the app.');
  writeFileSync(file + '.sha256', sha256 + '  ' + filename + '\n');
  writeFileSync(path.join(directory, 'release.json'), JSON.stringify(manifest) + '\n');
}

if (require.main === module) signRelease('dist/release', process.env).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
module.exports = { signRelease };
