import { useEffect, useState } from 'react';
import { Button } from '@base-ui/react/button';
import { Dialog } from '@base-ui/react/dialog';
import { ChevronRight, Download, RefreshCw } from 'lucide-react';
import { Action, DialogFrame, Disclosure } from '../ui.jsx';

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

function Landscape() {
  return <svg className="hills" viewBox="0 0 300 130" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <defs>
      <linearGradient id="sky" x2="0" y2="1">
        <stop stopColor="var(--sky)"/>
        <stop offset="1" stopColor="var(--glow)"/>
      </linearGradient>
      <pattern id="grain" width="4" height="4" patternUnits="userSpaceOnUse">
        <circle cx="1" cy="1" r=".65" fill="#6a341a" opacity=".16"/>
      </pattern>
    </defs>
    <path fill="url(#sky)" d="M0 0h300v130H0z"/>
    <circle cx="207" cy="52" r="31" fill="var(--sun)"/>
    <path d="M0 82Q40 30 88 58T172 76T258 53L300 32V130H0" fill="var(--ridge)"/>
    <path d="M0 55Q59 50 130 90Q175 114 300 54V130H0" fill="var(--hill)"/>
    <path d="M0 123Q60 113 116 96T234 78T300 66V130H0" fill="var(--pines)"/>
    <path fill="var(--forest)" d="M0 80Q36 66 103 110T300 94V130H0"/>
    <path fill="url(#grain)" d="M0 0h300v130H0z"/>
    <path d="M97 31q6-2 9 3 3-6 10-6m10-9q4-1 6 2 0-3 6-4" fill="none" stroke="var(--forest)" strokeWidth="1.5"/>
  </svg>;
}

export function StorageSummary({ storage, localCount, catalogs, cloned, loading,
  storageError, localIncomplete, refresh, folder, scanFailed }) {
  const sources = catalogs.map(catalog => ({ ...catalog,
    available: catalog.projects?.filter(project => !cloned[catalog.id].has(project.id))
  }));
  const available = sources.flatMap(source => source.available ?? []);
  const remaining = estimatedSizes(available);
  const loaded = catalogs.some(catalog => catalog.projects);
  const incomplete = catalogs.filter(catalog => !catalog.projects || catalog.error);
  const projected = storage && loaded && {
    bytes: storage.bytes + remaining.bytes,
    unknown: storage.unknown + remaining.unknown
  };
  const size = storage && (storage.bytes || !storage.unknown) ? formatSize(storage.bytes) : '—';
  return <aside className="storage-card" aria-label="Project storage">
    <Landscape />
    <div className="storage-caption">
      <div className="eyebrow">On this Mac</div>
      <strong>{size}</strong>
      <p>{loading ? 'Measuring disk usage…' : storageError ? 'Measurement failed' :
        scanFailed ? 'Scan unavailable' : localCount == null ? 'Waiting for scan' : 'across ' + localCount + (localCount === 1 ? ' project' : ' projects')}</p>
      {(localIncomplete || Boolean(storage?.unknown)) && <p>Partial measurement</p>}
      {storage?.volume && <p className="free-space">{formatSize(storage.volume.available)} free on clone drive</p>}
      <Dialog.Root>
        <Dialog.Trigger className="quiet">Storage details <ChevronRight size={15} aria-hidden="true" /></Dialog.Trigger>
        <DialogFrame title="Project storage" id="storage-dialog"
          description="Totals include local projects and only the repositories still available to clone.">
          <div className="storage-heading">
            <strong>Project sizes</strong>
            <Action icon={RefreshCw} disabled={loading || localCount === null} onClick={refresh}>Refresh disk usage</Action>
          </div>
          <dl className="storage-totals">
            <StorageTotal label="On this Mac" partial={localIncomplete} data={storage} count={localCount}
              fallback={loading ? 'Measuring disk usage…' : storageError} />
            {sources.map(({ id, label, available, loading, error }) => <StorageTotal key={id}
              label={label + ' to clone'} data={available && estimatedSizes(available)} count={available?.length}
              estimate fallback={loading ? 'Loading…' : error ? (available ? 'Refresh failed' : 'List unavailable') : ''} />)}
            <StorageTotal label="Extra for remaining clones" partial={incomplete.length > 0} data={loaded ? remaining : null}
              count={loaded ? available.length : null} estimate />
            <StorageTotal label="Total after cloning" total partial={localIncomplete || incomplete.length > 0} data={projected}
              count={loaded && localCount !== null ? localCount + available.length : null} estimate />
          </dl>
          {storage?.volume && <p>
            {formatSize(storage.volume.available)} available of {formatSize(storage.volume.capacity)} on the default clone drive ({folder}).
          </p>}
          {localIncomplete && <p>Some project locations couldn’t be read. Local and projected totals may be incomplete.</p>}
          {projected && incomplete.length > 0 && <p>Projected total uses the last available lists. {incomplete.map(catalog => catalog.label).join(' and ')} data may be incomplete.</p>}
          <p>Estimates exclude unknown sizes. Clones may take more space.</p>
          {loaded && <Disclosure label="All repositories, including those already cloned">
            <dl className="storage-totals">
              {catalogs.map(({ id, label, projects }) => <StorageTotal key={id} label={label}
                data={projects && estimatedSizes(projects)} count={projects?.length} estimate />)}
            </dl>
          </Disclosure>}
        </DialogFrame>
      </Dialog.Root>
    </div>
  </aside>;
}

function StorageTotal({ label, data, count, estimate, fallback, total, partial }) {
  const value = data && (data.bytes > 0 || !data.unknown) ? formatSize(data.bytes) : '—';
  const details = [
    count != null && count + (count === 1 ? ' project' : ' projects'),
    data?.unknown && data.unknown + (data.unknown === 1 ? ' size unavailable' : ' sizes unavailable'),
    fallback
  ].filter(Boolean);
  return <div className={total ? 'storage-total' : undefined}>
    <dt>{label}</dt>
    <dd><strong>{value !== '—' && Boolean(partial || data?.unknown) && <small>Partial </small>}
      {estimate && value !== '—' ? '≈ ' + value : value}</strong></dd>
    {details.length > 0 && <dd>{details.join(' · ')}</dd>}
  </div>;
}

export function RemoteProjects({ label, projects, loading, error, cloned, hasFolder, busy, query, requestClone }) {
  const [limit, setLimit] = useState(50);
  useEffect(() => setLimit(50), [query]);
  const available = projects?.filter(project => !cloned.has(project.id)) ?? [];
  const visible = available.filter(project => project.name.toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    {error?.includes('auth login') && <div role="status" className="callout">
      <strong>Connect your {label} account</strong>
      <p>{error.startsWith('Install ') ? 'Install ' + label + ' CLI first. ' : ''}Open Terminal and run this command to sign in.</p>
      <code>{label === 'GitHub' ? 'gh' : 'glab'} auth login</code>
      <p>Follow the prompts, then choose Refresh {label} above.</p>
    </div>}
    <output aria-live="polite">{loading ? 'Loading ' + label + ' repositories…' : error?.includes('auth login') ? '' : error}</output>
    {!hasFolder && Boolean(available.length) && <p className="github-folder-notice">
      Set up a project folder in Settings before cloning a repository.
    </p>}
    {projects && <div className="project-list">
      <div className="github-project-row github-project-head"><span>Available to clone</span><span>{label} size</span><span /></div>
      {visible.slice(0, limit).map(project => <div key={project.id} className="github-project-row">
        <strong>{project.name}</strong>
        <span>{project.bytes === null ? 'Unavailable' : '≈ ' + formatSize(project.bytes)}</span>
        <Action icon={Download} disabled={!hasFolder || busy || loading} aria-label={'Clone ' + project.name}
          onClick={() => requestClone(project)}>Clone</Action>
      </div>)}
      {!visible.length && projects && <p className="empty">{available.length ? 'No repositories match your search.' : 'No additional repositories to clone.'}</p>}
      {visible.length > limit && <div className="empty"><Button onClick={() => setLimit(limit + 50)}>Show more repositories</Button></div>}
    </div>}
  </>;
}
