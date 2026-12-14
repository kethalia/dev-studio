import { useEffect, useRef, useState } from 'react';
import { Button } from '@base-ui/react/button';
import { Collapsible } from '@base-ui/react/collapsible';
import { needsAttention, projectTasks, ready } from './tasks.cjs';
import { cloneTarget } from '../../../packages/core/repos.cjs';
import { Dialog } from '@base-ui/react/dialog';
import { Input } from '@base-ui/react/input';
import { Tabs } from '@base-ui/react/tabs';
import { Select } from '@base-ui/react/select';
import { ArrowDownToLine, Bell, BellRing, Check, ChevronDown, CircleCheck, CloudOff, GitBranch,
  Link2, PencilLine, RefreshCw, TriangleAlert } from 'lucide-react';
import { useCatalog } from './use-catalog.jsx';
import { formatSize, RemoteProjects, StorageSummary } from './storage.jsx';
import { cleanError, Confirm, DialogFrame, Disclosure, Header, Action, IconButton, SearchField, TickBox } from '../ui.jsx';

const providers = [
  { id: 'github', label: 'GitHub' },
  { id: 'gitlab', label: 'GitLab' }
];

const resultLabels = {
  Fetched: 'Checked online',
  Pulled: 'Downloaded changes',
  'No incoming commits': 'Already up to date',
  'No remote tracking branch': 'No online branch linked',
  'Local changes or Git operation in progress': 'Skipped because this project has local edits or another operation is running',
  'Branch has diverged': 'Skipped because there are changes on both sides',
  'Upstream unavailable': 'The online branch is unavailable'
};

function status(repo) {
  if (repo.checkFailed) return 'Check failed';
  if (repo.inProgress) return 'Git operation in progress';
  if (repo.ahead && repo.behind) return 'Changes on both sides';
  if (repo.dirty && repo.behind) return repo.behind + (repo.behind === 1 ? ' change blocked' : ' changes blocked');
  if (repo.dirty) return 'Local edits';
  if (repo.behind) return repo.behind + (repo.behind === 1 ? ' new change' : ' new changes');
  if (repo.ahead) return repo.ahead + ' local ' + (repo.ahead === 1 ? 'change' : 'changes') + ' to share';
  if (!repo.upstream || !repo.remote) return 'No online branch linked';
  if (!repo.trackingAvailable) return 'Online branch unavailable';
  return 'Up to date';
}

function guidance(repo) {
  if (repo.checkFailed) return 'Check your connection and account access, then try another online check.';
  if (repo.inProgress) return 'Finish the current Git operation before downloading changes.';
  if (repo.ahead && repo.behind) return 'Resolve the differences between the local and online branches in your Git client first.';
  if (repo.dirty) return 'Commit or set aside your local edits in your Git client before downloading.';
  if (repo.ahead) return 'Push the saved changes from your Git client when you’re ready to share them.';
  if (!repo.remote || !repo.upstream) return 'Link an online branch in your Git client to enable checks and notifications.';
  if (!repo.trackingAvailable) return 'Check whether the online branch still exists and you have access.';
  return ready(repo) ? 'Downloading changes updates files in this folder only.' : 'No incoming changes at the last known revision.';
}

function AddProject({ gitlabSize, busy, clone, folders, defaultFolder, requested }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [folder, setFolder] = useState(null);
  const [online, setOnline] = useState(null);
  const destination = folders.includes(folder) ? folder : defaultFolder ?? null;
  const [message, setMessage] = useState('');
  const inputRef = useRef(null);
  let name = online?.name;
  if (!online && url.trim()) {
    try { name = cloneTarget(url).directory; } catch { /* The main process validates submitted links. */ }
  }
  const path = name && destination ? destination.replace(/\/$/, '') + '/' + name : '';

  useEffect(() => {
    if (!requested) return;
    setOnline(requested.project);
    setFolder(null);
    setMessage('');
    setOpen(true);
  }, [requested]);

  useEffect(() => {
    if (!open || online?.provider !== 'gitlab' || online.bytes != null || !gitlabSize) return;
    let active = true;
    gitlabSize(online.id, online.query).then(bytes => {
      if (active && bytes != null) setOnline({ ...online, bytes });
    }).catch(() => {}); // A size estimate is optional.
    return () => { active = false; };
  }, [open, online, gitlabSize]);

  function changeOpen(next, details) {
    if (busy) {
      details.cancel();
      return;
    }
    setOpen(next);
    if (next) {
      setOnline(null);
      setFolder(null);
      setMessage('');
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (busy || !destination || !name) return;
    setMessage('Adding the project…');
    try {
      await clone(url, destination, online, path);
      setMessage('');
      setUrl('');
      setOpen(false);
    } catch (error) {
      setMessage(cleanError(error));
    }
  }

  return <Dialog.Root open={open} onOpenChange={changeOpen}>
    <Dialog.Trigger id="clone-open" hidden={!folders.length} disabled={busy || !folders.length} className="primary with-icon">
      <Link2 size={15} aria-hidden="true" /> Clone via link
    </Dialog.Trigger>
    <DialogFrame id="clone-dialog" title={online ? 'Clone ' + online.name : 'Clone a project'} busy={busy} initialFocus={online ? undefined : inputRef}
      description={online ? 'Save a local copy. The original ' + online.label + ' repository stays unchanged.' :
        'Paste a clone link from GitHub, GitLab, or another Git host.'}>
      <form onSubmit={submit}>
        {!online && <>
          <label className="project-field" htmlFor="clone-url">Clone link</label>
          <Input ref={inputRef} id="clone-url" type="text" value={url} onValueChange={value => { setUrl(value); setMessage(''); }}
            placeholder="https://github.com/owner/project.git" required maxLength={2048} readOnly={busy} aria-invalid={Boolean(url.trim() && !name)} aria-describedby="clone-help" />
          <small id="clone-help">{url.trim() && !name ? 'Enter a valid HTTPS or SSH link with the owner and project name. Leave out passwords and tokens.' : 'Use HTTPS or SSH without a password or access token.'}</small>
        </>}
        <Select.Root items={folders} value={destination} onValueChange={setFolder} disabled={busy}>
          <Select.Label className="project-field">Save in</Select.Label>
          <Select.Trigger className="clone-folder-trigger">
            <Select.Value /><Select.Icon><ChevronDown size={16} aria-hidden="true" /></Select.Icon>
          </Select.Trigger>
          <Select.Portal>
            <Select.Positioner alignItemWithTrigger={false} sideOffset={4} className="clone-folder-positioner">
              <Select.Popup className="clone-folder-popup">
                <Select.List>
                  {folders.map(location => <Select.Item key={location} value={location} className="clone-folder-option">
                    <Select.ItemText>{location}</Select.ItemText>
                    <Select.ItemIndicator><Check size={14} aria-hidden="true" /></Select.ItemIndicator>
                  </Select.Item>)}
                </Select.List>
              </Select.Popup>
            </Select.Positioner>
          </Select.Portal>
        </Select.Root>
        {path && <div className="path-preview">New folder<strong>{path}</strong>
          {online && <small>{online.bytes == null ? 'Repository size unknown' : 'About ' + formatSize(online.bytes) + ' reported. Local files can take more space.'}</small>}
        </div>}
        <output id="clone-error" aria-live="polite">{message}</output>
        <div className="controls dialog-actions">
          <Dialog.Close id="clone-close" disabled={busy}>Cancel</Dialog.Close>
          <Button type="submit" className="primary" disabled={busy || !destination || !name}>{busy ? 'Cloning…' : 'Clone project'}</Button>
        </div>
      </form>
    </DialogFrame>
  </Dialog.Root>;
}

function ProjectRow({ repo, size, selected, selecting, busy, onSelect, onWatch, onDownload, onRetry }) {
  const parts = repo.name.split('/');
  const title = parts.pop();
  const checkedAt = repo.lastCheck ? new Date(repo.lastCheck).toLocaleString() : 'No successful check yet';
  const branch = repo.branch === '(detached)' ? 'No branch selected' : repo.branch;
  const needsReview = needsAttention(repo) && !ready(repo);
  const StatusIcon = repo.checkFailed ? CloudOff : ready(repo) ? ArrowDownToLine :
    !needsReview ? CircleCheck : repo.dirty && !repo.behind ? PencilLine : TriangleAlert;
  const watchLabel = !repo.remote ? 'Link an online branch to enable notifications for ' + title :
    (repo.subscribed ? 'Stop notifications for ' : 'Notify me about ') + repo.name;
  return <Collapsible.Root className={'project-item' + (selected ? ' selected' : '')}>
    <div className="project-row">
      {selecting && <TickBox aria-label={'Select ' + repo.directory} checked={selected} onCheckedChange={onSelect} />}
      <Collapsible.Trigger className="project-name" title={repo.name + ' · ' + branch} aria-label={'Details for ' + repo.directory}>
        <strong>{title}</strong>
        <small>{parts.join('/') || repo.folder} <GitBranch size={13} aria-hidden="true" /> {branch}</small>
      </Collapsible.Trigger>
      <small className="project-size">{formatSize(size)}</small>
      <span className={'project-status ' + (repo.checkFailed ? 'failed' : needsReview ? 'attention' : ready(repo) ? 'incoming' : 'current')}>
        <StatusIcon size={15} aria-hidden="true" />{status(repo)}
      </span>
      <IconButton className="icon-button project-watch" icon={repo.subscribed ? BellRing : Bell} label={watchLabel}
        aria-pressed={repo.subscribed} disabled={busy || !repo.remote} onClick={() => onWatch(!repo.subscribed)} />
      {ready(repo) ? <Confirm className="primary project-action" trigger={<><ArrowDownToLine size={14} /> Download</>}
        aria-label={'Download changes for ' + repo.name} disabled={busy} title={'Download changes for ' + title + '?'}
        description={'Update files on ' + branch + ' in this folder only. Dev Studio skips projects with local edits.'}
        action="Download changes" confirm={onDownload}><div className="path-preview">{repo.directory}</div></Confirm> :
        repo.checkFailed ? <Button className="project-action" aria-label={'Retry online check for ' + repo.name} onClick={onRetry} disabled={busy}>Retry</Button> :
          <Collapsible.Trigger className="project-action" aria-label={(needsReview ? 'Review ' : 'Details for ') + repo.name}>
            {needsReview ? 'Review' : 'Details'}<ChevronDown size={14} aria-hidden="true" />
          </Collapsible.Trigger>}
    </div>
    <Collapsible.Panel className="disclosure-panel">
      <div className="project-detail"><p>{guidance(repo)}</p><strong>{repo.directory}</strong>
        <small>{branch} · {formatSize(size)} on disk · Last checked online: {checkedAt}</small>
      </div>
    </Collapsible.Panel>
  </Collapsible.Root>;
}

export function ProjectsScreen({ api, active = true, onSnapshot, filter, openFolders, sample = null }) {
  const [snapshot, setSnapshot] = useState(sample);
  const [query, setQuery] = useState('');
  const [focus, setFocus] = useState(null);
  const focusedPath = focus?.directory;
  const [remoteQueries, setRemoteQueries] = useState({});
  const [tab, setTab] = useState('local');
  const [requested, setRequested] = useState(null);
  const [storageResult, setStorage] = useState(null);
  const [sizeLoading, setSizeLoading] = useState(false);
  const [sizeError, setSizeError] = useState('');
  const [sizeRevision, setSizeRevision] = useState(0);
  const github = useCatalog(api, 'github', active && !sample && tab === 'github',
    remoteQueries.github?.trim() ?? '', snapshot?.githubOrganizations);
  const gitlab = useCatalog(api, 'gitlab', active && !sample && tab === 'gitlab',
    remoteQueries.gitlab?.trim() ?? '', snapshot?.gitlabGroups);
  const remoteState = { github, gitlab };
  const [selecting, setSelecting] = useState(false);
  const [report, setReport] = useState([]);
  const [selected, setSelected] = useState(new Set());
  const [busy, setBusy] = useState(!sample);
  const [message, setMessage] = useState(sample ? '' : 'Looking for projects…');
  const pending = useRef(!sample);
  const showAll = useRef(null);
  const repos = snapshot?.repos ?? [];
  const folders = snapshot?.folders ?? [];
  const storageKey = snapshot ? JSON.stringify([snapshot.defaultFolder, repos.map(repo => repo.directory)]) : null;
  const storage = storageResult?.key === storageKey ? storageResult.value : null;
  const bytesByDirectory = new Map(storage?.projects.map(project => [project.directory, project.bytes]));
  const catalogs = providers.map(provider => ({ ...provider, ...remoteState[provider.id] }));
  const storageCatalogs = providers.map(provider => ({ ...provider, ...remoteState[provider.id].base }));
  const localRemotes = new Set(repos.map(repo => repo.remoteKey).filter(Boolean));
  const cloned = {
    github: new Set(repos.map(repo => repo.githubId).filter(Boolean)),
    gitlab: new Set([...(gitlab.projects ?? []), ...(gitlab.base?.projects ?? [])].filter(project =>
      project.remotes.some(remote => localRemotes.has(remote))).map(project => project.id))
  };
  const searchText = query.trim().toLowerCase();
  const catalog = catalogs.find(provider => provider.id === tab);
  const linkedProject = focusedPath || (query.startsWith('/') && repos.some(repo => repo.directory === query) ? query : null);
  const visible = repos.filter(repo => linkedProject ? repo.directory === linkedProject :
    [repo.name, repo.branch, repo.directory].some(value => value?.toLowerCase().includes(searchText)));
  const scope = selecting ? 'selected' : focusedPath || searchText ? 'shown' : 'all';
  const { targets, hiddenCount, groups } = projectTasks(visible, selected, selecting);
  const allVisibleSelected = visible.length > 0 && visible.every(repo => selected.has(repo.directory));

  function accept(next) {
    setSnapshot(next);
    const known = new Set(next.repos.map(repo => repo.directory));
    setSelected(previous => new Set([...previous].filter(directory => known.has(directory))));
    onSnapshot?.(next);
  }

  useEffect(() => {
    let active = true;
    const unsubscribe = api.onChange?.(next => { if (active) accept(next); });
    if (!sample) {
      api.scan().then(next => {
        if (active) { accept(next); setMessage(''); }
      }).catch(error => {
        if (active) setMessage(cleanError(error));
      }).finally(() => {
        if (active) { pending.current = false; setBusy(false); }
      });
    }
    return () => {
      active = false;
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [api, onSnapshot, sample]);

  useEffect(() => {
    if (storageKey === null || !api.projectStorage) return;
    let active = true;
    setSizeLoading(true);
    setSizeError('');
    api.projectStorage().then(value => {
      if (active) setStorage({ key: storageKey, value });
    }).catch(error => {
      if (active) { setStorage(null); setSizeError(cleanError(error)); }
    }).finally(() => {
      if (active) setSizeLoading(false);
    });
    return () => { active = false; };
  }, [api, storageKey, sizeRevision]);

  useEffect(() => {
    if (!filter) return;
    stopSelecting();
    setReport([]);
    setMessage('');
    setTab('local');
    setQuery('');
    setFocus(filter);
    const frame = requestAnimationFrame(() => showAll.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [filter]);

  async function run(action, progress = '', reportError = true) {
    if (pending.current) {
      if (!reportError) throw new Error('Wait for the current project action to finish.');
      return;
    }
    pending.current = true;
    setBusy(true);
    setMessage(progress);
    setReport([]);
    try {
      const result = await action();
      setMessage(result ?? '');
    } catch (error) {
      setMessage(reportError ? cleanError(error) : '');
      if (!reportError) throw error;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function clearSearch() {
    setQuery('');
    setFocus(null);
    document.getElementById('search')?.focus();
  }

  function selectVisible(checked) {
    setSelected(previous => {
      const next = new Set(previous);
      for (const repo of visible) checked ? next.add(repo.directory) : next.delete(repo.directory);
      return next;
    });
  }

  function selectOne(directory, checked) {
    setSelected(previous => {
      const next = new Set(previous);
      if (checked) next.add(directory);
      else next.delete(directory);
      return next;
    });
  }

  function operate(operation, directories) {
    void run(async () => {
      const results = await api.operate(operation, directories);
      setSizeRevision(previous => previous + 1);
      setReport(results.map(result => {
        const name = (folders.length === 1 && repos.find(repo => repo.directory === result.directory)?.name) || result.directory;
        return name + ': ' + (resultLabels[result.message] ?? 'Could not complete the request. Check your connection and access to the project.');
      }));
      const done = results.filter(result => result.state === 'done').length;
      return (operation === 'fetch' ? 'Checked ' : 'Updated ') + done + ' of ' + results.length +
        (results.length === 1 ? ' project.' : ' projects.') + (done < results.length ? ' Review operation details.' : '');
    }, operation === 'fetch' ? 'Checking online…' : 'Downloading changes…');
  }

  function stopSelecting() {
    setSelecting(false);
    setSelected(new Set());
  }

  return <>
    <Header id="repo-title" title="Projects">
      <div className="controls">
        {tab === 'local' && <>
          <IconButton id="refresh" icon={RefreshCw} label="Rescan local project folders" disabled={busy}
            onClick={() => void run(async () => {
              accept(await api.scan());
              setSizeRevision(previous => previous + 1);
            }, 'Looking for projects…')} />
          <Button id="fetch" hidden={!repos.length} disabled={busy || !targets.length} onClick={() => operate('fetch', targets)}>
            {scope === 'shown' ? 'Check online' : 'Check ' + scope + ' online'} ({targets.length})
          </Button>
        </>}
        {catalog && <Action icon={RefreshCw} disabled={catalog.loading} onClick={() => void catalog.load('refresh')}>Refresh {catalog.label}</Action>}
        {snapshot && !folders.length && (catalog || repos.length > 0) && <Button className="primary" onClick={openFolders}>Set up folders…</Button>}
        <AddProject gitlabSize={api.gitlabSize} busy={busy} folders={folders} defaultFolder={snapshot?.defaultFolder} requested={requested}
          clone={(url, folder, online, path) => run(async () => {
            const next = online ? await api.cloneRemote(online.provider, online.id, folder, online.query) : await api.clone(url, folder);
            accept(next);
            stopSelecting();
            setTab('local');
            setQuery('');
            const found = next.repos.some(repo => repo.directory === path);
            setFocus(found ? { directory: path, cloned: true } : null);
            window.scrollTo(0, 0);
            return found ? '' : 'Project cloned to ' + path;
          }, '', false)} />
      </div>
    </Header>
    <Tabs.Root value={tab} onValueChange={setTab}>
      <div className="project-toolbar">
        <Tabs.List className="section-tabs" aria-label="Project location">
          <Tabs.Tab value="local">On this Mac {snapshot && <small>{repos.length}</small>}</Tabs.Tab>
          {catalogs.map(({ id, label, projects, hasMore }) => <Tabs.Tab key={id} value={id}>{label}
            {projects && <small>{projects.filter(project => !cloned[id].has(project.id)).length}{hasMore ? '+' : ''}</small>}
          </Tabs.Tab>)}
          <Tabs.Indicator className="tab-line" />
        </Tabs.List>
        {catalog ? <SearchField key={tab} value={remoteQueries[tab] ?? ''}
          onValueChange={value => setRemoteQueries(previous => ({ ...previous, [tab]: value }))}
          aria-label={'Find a ' + catalog.label + ' repository'} placeholder={'Find on ' + catalog.label} /> :
          <SearchField id="search" value={query} onValueChange={value => { setFocus(null); setQuery(value); }}
            placeholder={focusedPath ? 'Find another project' : 'Find a project'} aria-label="Find a project" />}
      </div>
      <div className="project-board">
        <div>
          {tab === 'local' && snapshot && <output id="message" aria-live="polite">{message}</output>}
          {tab === 'local' && report.length > 0 && <Disclosure key={message} label="Operation details" className="report" panelClass="project-detail">
            {report.map(line => <p key={line}>{line}</p>)}
          </Disclosure>}
          <Tabs.Panel value="local">
            {focusedPath ? <div className="project-focus">
              <div role="status"><strong>{focus.cloned ? 'Project cloned' : 'Showing one folder'}</strong><small>{focusedPath}</small></div>
              <Button ref={showAll} onClick={clearSearch}>Show all projects</Button>
            </div> : repos.length > 0 && <div className="controls bulk">
              {selecting ? <>
                <label className="controls"><TickBox aria-label="Select all shown" disabled={!visible.length} checked={allVisibleSelected}
                  indeterminate={!allVisibleSelected && visible.some(repo => selected.has(repo.directory))}
                  onCheckedChange={selectVisible} />Select all shown</label>
                <small>{selected.size} selected{hiddenCount > 0 && ' · ' + hiddenCount + ' hidden by search'}</small>
                {/* Close the confirmation if polling changes the list of target folders. */}
                <Confirm key={JSON.stringify(targets)} id="pull" trigger={'Download ' + scope + ' (' + targets.length + ')'} disabled={busy || !targets.length}
                  title={'Download changes for ' + targets.length + (targets.length === 1 ? ' project?' : ' projects?')}
                  description="Check these folders online and update clean branches. Projects with local edits or conflicting changes will be skipped."
                  action="Download changes" confirm={() => operate('pull', targets)}>
                  <ul className="targets">{targets.map(path => <li key={path}>{path}</li>)}</ul>
                </Confirm>
                <Button onClick={stopSelecting}>Done</Button>
              </> : <>
                <small>{repos.some(repo => repo.subscribed) ?
                  repos.filter(repo => repo.subscribed).length + ' watched · Checked online every 3 minutes' :
                  'Use the bell to check a project online every 3 minutes.'}</small>
                <Button className="quiet" onClick={() => setSelecting(true)}>Select projects</Button>
              </>}
            </div>}
            <div id="repos">
              {!snapshot && <div className="empty">
                <strong>{busy ? 'Scanning project folders…' : 'Couldn’t scan project folders'}</strong>
                <p role="status">{busy ? 'Checking local branches and changes.' : message}</p>
                {!busy && <Button onClick={() => void run(async () => { accept(await api.scan()); }, 'Looking for projects…')}>Retry scan</Button>}
              </div>}
              {groups.filter(([, group]) => group.length).map(([title, group]) =>
                <Disclosure key={title + (focusedPath || searchText ? '-filtered' : '')} defaultOpen className="project-group" panelClass="group-list"
                  label={<>{title}<span className="group-count">{group.length}</span></>}>
                  {group.map(repo => <ProjectRow key={repo.directory} repo={repo} size={bytesByDirectory.get(repo.directory)}
                    selected={selected.has(repo.directory)} selecting={selecting} busy={busy}
                    onSelect={checked => selectOne(repo.directory, checked)}
                    onDownload={() => operate('pull', [repo.directory])} onRetry={() => operate('fetch', [repo.directory])}
                    onWatch={checked => void run(async () => {
                      await api.subscribe(repo.directory, checked);
                    }, 'Saving notification preference…')} />)}
                </Disclosure>)}
              {!visible.length && snapshot && <div className="empty">
                <strong>{focusedPath ? 'This folder is no longer in the scan.' : query ? 'No matching projects' : 'No local projects yet'}</strong>
                {focusedPath ? null : query ? <Button onClick={clearSearch}>Clear search</Button> :
                  <><p>{folders.length ? 'Clone a project or add a folder that contains Git projects.' :
                    'Choose where Dev Studio should look for projects and save new clones.'}</p>
                    <Button onClick={openFolders}>{folders.length ? 'Manage project folders' : 'Set up folders…'}</Button></>}
              </div>}
            </div>
            {Boolean(snapshot?.failures?.length) && <Disclosure label={'Unreadable locations (' + snapshot.failures.length + ')'}>
              <ul>{snapshot.failures.map(location => <li key={location}>{location}</li>)}</ul>
            </Disclosure>}
          </Tabs.Panel>
          {catalogs.map(({ id, label, projects, loading, error, load, retry, hasMore, fetchedAt }) => <Tabs.Panel key={id} value={id}>
            <RemoteProjects key={remoteQueries[id] ?? ''} hasMore={hasMore} fetchedAt={fetchedAt} onMore={() => void load('more')}
              onRetry={() => void load(retry)} label={label} projects={projects} loading={loading} error={error} cloned={cloned[id]}
              hasFolder={folders.length > 0} busy={busy} query={remoteQueries[id] ?? ''}
              requestClone={project => setRequested({ project: { ...project, provider: id, label, query: remoteQueries[id]?.trim() ?? '' } })} />
          </Tabs.Panel>)}
        </div>
        <StorageSummary scanFailed={!snapshot && !busy} storage={storage} localCount={snapshot ? repos.length : null} catalogs={storageCatalogs}
          cloned={cloned} loading={sizeLoading} storageError={sizeError}
          localIncomplete={Boolean(snapshot?.failures?.length)} folder={snapshot?.defaultFolder}
          refresh={() => setSizeRevision(previous => previous + 1)} />
      </div>
    </Tabs.Root>
  </>;
}
