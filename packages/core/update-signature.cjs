const { createPublicKey, verify } = require('node:crypto');

function publicKey(encoded) {
  try {
    const der = Buffer.from(encoded, 'base64');
    const key = createPublicKey({ key: der, format: 'der', type: 'spki' });
    if (key.asymmetricKeyType === 'ed25519' &&
        key.export({ type: 'spki', format: 'der' }).toString('base64') === encoded) return key;
  } catch {}
  throw new Error('Expected an Ed25519 public key in base64 SPKI format.');
}

// The signed tuple fixes the application, platform and wire format independently of JSON key order.
function signedBytes({ version, downloadUrl, sha256 }) {
  return Buffer.from(JSON.stringify(['com.kethalia.devstudio/darwin-arm64/v1', version, downloadUrl, sha256]));
}

function verifyRelease(release, key) {
  const { signature, sha256 } = release;
  if (!key || key.asymmetricKeyType !== 'ed25519' || !/^[a-f0-9]{64}$/.test(sha256) ||
      typeof signature !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(signature)) return false;
  const bytes = Buffer.from(signature, 'base64');
  return bytes.toString('base64') === signature && verify(null, signedBytes(release), key, bytes);
}

module.exports = { publicKey, signedBytes, verifyRelease };
