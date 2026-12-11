import { useState } from 'react';
import { Button } from '@base-ui/react/button';
import { Download, RefreshCw } from 'lucide-react';
import { Action, SearchField } from '../ui.jsx';

const sizes = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

export function formatSize(bytes) {
  if (typeof bytes !== 'number') return '—';
  let unit = 0;
  while (bytes >= 1024 && unit < sizes.length - 1) {
    bytes /= 1024;
    unit++;
  }
  return number.format(bytes) + ' ' + sizes[unit];
}

function estimatedSizes(projects) {
  let bytes = 0;
  let unknown = 0;
  for (const project of projects) {
    if (typeof project.bytes !== 'number') unknown++;
    else bytes += project.bytes;
  }
  return { bytes, unknown };
}

export function StorageSummary({ storage, localCount, githubProjects, cloned, loading, remoteLoading,
  storageError, remoteError, localIncomplete, refresh, folder }) {
  const available = githubProjects?.filter(project => !cloned.has(project.id));
  const remote = githubProjects && estimatedSizes(githubProjects);
  const remaining = available && estimatedSizes(available);
  const projected = storage && remaining && {
    bytes: storage.bytes + remaining.bytes,
    unknown: storage.unknown + remaining.unknown
  };
  return <section className="storage-summary" aria-labelledby="storage-title">
    <div className="storage-heading">
      <h2 id="storage-title">Project storage</h2>
      <Action icon={RefreshCw} disabled={loading || localCount === null} onClick={refresh}>Refresh disk usage</Action>
    </div>
    <dl className="storage-totals">
      <StorageTotal label="On this Mac" data={storage} count={localCount}
        fallback={loading ? 'Measuring disk usage…' : storageError} />
      <StorageTotal label="All GitHub repositories" data={remote} count={githubProjects?.length}
        estimate fallback={remoteLoading ? 'Loading GitHub…' : remoteError ? 'GitHub list unavailable' : ''} />
      <StorageTotal label="If you clone the rest" data={projected}
        count={available && localCount !== null ? localCount + available.length : null} estimate />
    </dl>
    {storage?.volume && <p title={folder}>
      {formatSize(storage.volume.available)} available of {formatSize(storage.volume.capacity)} on the default clone drive.
    </p>}
    {localIncomplete && <p>Some project locations couldn’t be read. Local and projected totals may be incomplete.</p>}
    <p>GitHub reports repository sizes. Actual clones can take more space.</p>
  </section>;
}

function StorageTotal({ label, data, count, estimate, fallback }) {
  const value = data && (data.bytes > 0 || !data.unknown) ? formatSize(data.bytes) : '—';
  return <div>
    <dt>{label}</dt>
    <dd><strong>{estimate && value !== '—' ? '≈ ' + value : value}</strong></dd>
    <dd>{count != null && count + (count === 1 ? ' project' : ' projects')}
      {data?.unknown ? ' · ' + data.unknown + ' sizes unavailable' : fallback ? (count != null ? ' · ' : '') + fallback : ''}</dd>
  </div>;
}

export function GitHubProjects({ projects, loading, error, cloned, hasFolder, busy, refresh, requestClone, openFolders }) {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(50);
  const available = projects?.filter(project => !cloned.has(project.id)) ?? [];
  const visible = available.filter(project => project.name.toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <div className="controls toolbar">
      <SearchField value={query} onValueChange={value => { setQuery(value); setLimit(50); }}
        aria-label="Find a GitHub repository" placeholder="Find a GitHub repository" />
      <Action icon={RefreshCw} disabled={loading} onClick={refresh}>Refresh GitHub</Action>
    </div>
    <output aria-live="polite">{loading ? 'Loading GitHub repositories…' : error}</output>
    {!hasFolder && Boolean(available.length) && <p className="github-folder-notice">
      <Button onClick={openFolders}>Choose a project folder</Button> to clone a repository.
    </p>}
    <div className="project-list">
      <div className="github-project-row github-project-head"><span>Available to clone</span><span>GitHub size</span><span /></div>
      {visible.slice(0, limit).map(project => <div key={project.id} className="github-project-row">
        <strong>{project.name}</strong>
        <span>{project.bytes === null ? '—' : '≈ ' + formatSize(project.bytes)}</span>
        <Action icon={Download} disabled={!hasFolder || busy} aria-label={'Clone ' + project.name}
          onClick={() => requestClone(project)}>Clone</Action>
      </div>)}
      {!visible.length && projects && <p className="empty">{available.length ? 'No repositories match your search.' : 'No additional repositories to clone.'}</p>}
      {visible.length > limit && <div className="empty"><Button onClick={() => setLimit(limit + 50)}>Show more repositories</Button></div>}
    </div>
  </>;
}
