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
  return {
    version: remote.join('.'),
    downloadUrl: httpsUrl(manifest.downloadUrl),
    available: different !== -1 && remote[different] > installed[different]
  };
}

async function checkRelease(url, installedVersion, request = fetch) {
  const signal = AbortSignal.timeout(10_000);
  let current = httpsUrl(url);
  let response;
  for (let hop = 0; hop <= 5; hop++) {
    response = await request(current, {
      signal, redirect: 'manual', headers: { Accept: 'application/json' }
    });
    if (![301, 302, 303, 307, 308].includes(response.status)) break;
    const location = response.headers.get('location');
    await response.body?.cancel();
    if (!location || hop === 5) throw new Error('The release feed could not be redirected.');
    current = httpsUrl(new URL(location, current).href);
  }
  if (!response.ok || !response.body) throw new Error('The release feed could not be read.');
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

module.exports = { checkRelease, httpsUrl, releaseStatus };
