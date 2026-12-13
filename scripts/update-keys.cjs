const { generateKeyPairSync } = require('node:crypto');
const { realpathSync, mkdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');

const output = process.argv[2];
if (!output) throw new Error('Supply a new directory outside the project for the update keys.');
const directory = path.join(realpathSync(path.dirname(path.resolve(output))), path.basename(path.resolve(output)));
const project = realpathSync(path.resolve(__dirname, '..'));
if (directory === project || directory.startsWith(project + path.sep)) {
  throw new Error('Keep release keys outside the project.');
}
mkdirSync(directory, { mode: 0o700 });
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
for (const [file, key, type] of [['public.txt', publicKey, 'spki'], ['private.txt', privateKey, 'pkcs8']]) {
  writeFileSync(path.join(directory, file), key.export({ type, format: 'der' }).toString('base64'),
    { mode: 0o600, flag: 'wx' });
}
console.log('Created public.txt and private.txt in', directory);
console.log('Keep private.txt secret and back it up securely. Reuse this pair for future releases.');
