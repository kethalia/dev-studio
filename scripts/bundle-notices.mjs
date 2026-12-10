import { readFile } from 'node:fs/promises';
import path from 'node:path';

export async function bundleNotices(metafile, basedir) {
  const inputs = Object.values(metafile.outputs).flatMap(output => Object.keys(output.inputs));
  const packages = new Set(inputs.map(input => input.match(/(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1]).filter(Boolean));
  const notices = await Promise.all([...packages].sort().map(async name => {
    const license = await readFile(path.join(basedir, 'node_modules', name, 'LICENSE'), 'utf8');
    return name + '\n' + license.trimEnd();
  }));
  return notices.join('\n\n--------------------\n\n') + '\n';
}
