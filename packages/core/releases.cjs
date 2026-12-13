function httpsUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) throw new Error('Enter a valid HTTPS URL.');
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Enter a valid HTTPS URL.');
  }
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Use an HTTPS URL without embedded credentials.');
  return url.href;
}

function numbers(version) {
  if (typeof version !== 'string' || !/^v?(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/.test(version)) {
    throw new Error('Release versions must use a stable major.minor.patch number.');
  }
  return version.replace(/^v/, '').split('.').map(Number);
}

function releaseStatus(installedVersion, manifest) {
  const installed = numbers(installedVersion);
  const remote = numbers(manifest?.version);
  const different = remote.findIndex((value, index) => value !== installed[index]);
  const { sha256 } = manifest;
  if (sha256 !== undefined && (typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(sha256))) {
    throw new Error('The update has an invalid SHA-256 checksum.');
  }
  return {
    ...(typeof manifest.signature === 'string' && { signature: manifest.signature }),
    ...(sha256 && { sha256: sha256.toLowerCase() }),
    version: remote.join('.'),
    downloadUrl: httpsUrl(manifest.downloadUrl),
    available: different !== -1 && remote[different] > installed[different]
  };
}

async function fetchHttps(url, request, signal, accept) {
  let current = httpsUrl(url);
  let response;
  for (let hop = 0; hop <= 5; hop++) {
    response = await request(current, {
      signal, redirect: 'manual', headers: { Accept: accept }
    });
    if (![301, 302, 303, 307, 308].includes(response.status)) break;
    const location = response.headers.get('location');
    await response.body?.cancel();
    if (!location || hop === 5) throw new Error('The release feed could not be redirected.');
    current = httpsUrl(new URL(location, current).href);
  }
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error('The update server could not provide the requested file.');
  }
  return response;
}

async function checkRelease(url, installedVersion, request = fetch) {
  const response = await fetchHttps(url, request, AbortSignal.timeout(10_000), 'application/json');
  let size = 0;
  const bytes = [];
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 64 * 1024) throw new Error('The release feed exceeds 64 KB.');
    bytes.push(chunk);
  }
  let manifest;
  try {
    manifest = JSON.parse(Buffer.concat(bytes).toString('utf8'));
  } catch {
    throw new Error('The release feed does not contain valid JSON.');
  }
  return releaseStatus(installedVersion, manifest);
}

const maxArchiveSize = 384 * 1024 * 1024;

async function downloadRelease(release, file, progress, request = fetch) {
  if (!release.available || !/^[a-f0-9]{64}$/.test(release.sha256)) {
    throw new Error('This feed has no valid SHA-256 checksum. Ask the publisher for a verified release.');
  }
  const { createHash } = require('node:crypto');
  const { createWriteStream } = require('node:fs');
  const { pipeline } = require('node:stream/promises');
  const response = await fetchHttps(release.downloadUrl, request, AbortSignal.timeout(300_000), 'application/octet-stream');
  const total = Number(response.headers.get('content-length')) || 0;
  if (total > maxArchiveSize) {
    await response.body.cancel();
    throw new Error('The update exceeds 384 MB.');
  }
  const hash = createHash('sha256');
  let received = 0;
  let next = 0;
  await pipeline(response.body, async function* (chunks) {
    for await (const chunk of chunks) {
      received += chunk.length;
      if (received > maxArchiveSize) throw new Error('The update exceeds 384 MB.');
      hash.update(chunk);
      if (received >= next) {
        progress(received, total);
        next = received + 1024 * 1024;
      }
      yield chunk;
    }
  }, createWriteStream(file, { flags: 'wx', mode: 0o600 }));
  if (!received || (total && total !== received) || hash.digest('hex') !== release.sha256) {
    throw new Error('The download failed its SHA-256 check. Nothing was installed.');
  }
}

module.exports = { checkRelease, downloadRelease, httpsUrl, releaseStatus };
