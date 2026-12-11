import { useEffect, useRef, useState } from 'react';
import { Button } from '@base-ui/react/button';
import { Dialog } from '@base-ui/react/dialog';
import { Input } from '@base-ui/react/input';
import { Select } from '@base-ui/react/select';
import { ArrowDownToLine, Check, ChevronDown, Plus, RefreshCw, Search } from 'lucide-react';
import { Action, cleanError, DialogFrame, TickBox } from '../ui.jsx';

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
  if (repo.inProgress) return 'Another change is in progress';
  if (repo.ahead && repo.behind) return 'Changes on both sides';
  if (repo.dirty && repo.behind) return 'Save local edits before downloading';
  if (repo.dirty) return 'Local edits';
  if (repo.behind) return repo.behind + (repo.behind === 1 ? ' new change' : ' new changes');
  if (repo.ahead) return repo.ahead + ' local ' + (repo.ahead === 1 ? 'change' : 'changes') + ' to share';
  if (repo.checkFailed) return 'Could not check online';
  if (!repo.upstream) return 'No online branch linked';
  if (!repo.trackingAvailable) return 'Online branch unavailable';
  return 'Up to date';
}

function needsAttention(repo) {
  return repo.behind || repo.ahead || repo.dirty || repo.inProgress || repo.checkFailed || !repo.trackingAvailable;
}

function AddProject({ busy, clone, folders, defaultFolder }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [folder, setFolder] = useState(null);
  const destination = folders.includes(folder) ? folder : defaultFolder ?? null;
  const [message, setMessage] = useState('');
  const inputRef = useRef(null);

  function changeOpen(next, details) {
    if (busy) {
      details.cancel();
      return;
    }
    setOpen(next);
    if (next) {
      setFolder(null);
      setMessage('');
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (busy || !destination) return;
    setMessage('Adding the project…');
    try {
      await clone(url, destination);
      setMessage('');
      setUrl('');
      setOpen(false);
    } catch (error) {
      setMessage(cleanError(error));
    }
  }

  return <Dialog.Root open={open} onOpenChange={changeOpen}>
    <Dialog.Trigger id="clone-open" disabled={busy || !folders.length} className="primary with-icon">
      <Plus size={16} aria-hidden="true" /> Add a project
    </Dialog.Trigger>
    <DialogFrame id="clone-dialog" title="Add a GitLab project" busy={busy} initialFocus={inputRef}
      description="Copy the clone link from GitLab. Dev Studio will recreate the project’s group folders inside the location you choose.">
      <form onSubmit={submit}>
        <label className="project-field" htmlFor="clone-url">GitLab clone link</label>
        <Input ref={inputRef} id="clone-url" type="text" value={url} onValueChange={setUrl}
          placeholder="git@gitlab.com:group/project.git" required maxLength={2048} readOnly={busy} />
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
        <output id="clone-error" aria-live="polite">{message}</output>
        <div className="controls dialog-actions">
          <Dialog.Close id="clone-close" disabled={busy}>Cancel</Dialog.Close>
          <Button type="submit" className="primary" disabled={busy || !destination}>Add project</Button>
        </div>
      </form>
    </DialogFrame>
  </Dialog.Root>;
}

function ProjectRow({ repo, selected, busy, showFolder, onSelect, onWatch }) {
  const parts = repo.name.split('/');
  const title = parts.pop();
  const checkedAt = repo.lastCheck ? new Date(repo.lastCheck) : null;
  const branch = repo.branch === '(detached)' ? 'No branch selected' : repo.branch;
  return <div className={'project-row' + (selected ? ' selected' : '')}>
    <TickBox aria-label={'Select ' + (showFolder ? repo.directory : repo.name)} checked={selected} onCheckedChange={onSelect} />
    <div><strong>{title}</strong><small>{[parts.join('/'), branch].filter(Boolean).join(' / ')}</small>
      {showFolder && <small>{repo.folder}</small>}</div>
    <div className={'project-status' + (needsAttention(repo) ? ' attention' : '')}>
      <span>{status(repo)}</span>
      {repo.checkFailed && Boolean(repo.behind) && <small>Latest online check failed</small>}
    </div>
    <small className="project-check" title={checkedAt ? 'Last check: ' + checkedAt.toLocaleString() : 'No successful online check yet'}>
      {checkedAt ? checkedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : 'Never'}
    </small>
    <TickBox className="project-watch" aria-label={'Notify me about ' + (showFolder ? repo.directory : repo.name)} disabled={busy || !repo.remote}
      checked={repo.subscribed} onCheckedChange={onWatch}
      title={repo.remote ? 'Check for new online changes while Dev Studio runs' : 'Link an online branch to use notifications'} />
  </div>;
}

export function ProjectsScreen({ api, onSnapshot, filter, openFolders, sample = null }) {
  const [snapshot, setSnapshot] = useState(sample);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [busy, setBusy] = useState(!sample);
  const [message, setMessage] = useState(sample ? '' : 'Looking for projects…');
  const pending = useRef(!sample);
  const search = useRef(null);
  const repos = snapshot?.repos ?? [];
  const folders = snapshot?.folders ?? [];
  const searchText = query.trim().toLowerCase();
  const linkedProject = filter?.directory === query ? filter.directory : null;
  const visible = repos.filter(repo => linkedProject ? repo.directory === linkedProject :
    [repo.name, repo.branch, repo.directory].some(value => value?.toLowerCase().includes(searchText)));
  const count = selected.size;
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
    if (!filter) return;
    setQuery(filter.directory);
    search.current?.focus();
  }, [filter]);

  async function run(action, progress = '', reportError = true) {
    if (pending.current) {
      if (!reportError) throw new Error('Wait for the current project action to finish.');
      return;
    }
    pending.current = true;
    setBusy(true);
    setMessage(progress);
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

  function operate(operation) {
    const directories = count ? [...selected] : repos.map(repo => repo.directory);
    void run(async () => {
      const results = await api.operate(operation, directories);
      return results.map(result => {
        const name = (folders.length === 1 && repos.find(repo => repo.directory === result.directory)?.name) || result.directory;
        return name + ': ' + (resultLabels[result.message] ?? 'Could not complete the request. Check your connection and access to the project.');
      }).join('\n');
    }, operation === 'fetch' ? 'Checking online…' : 'Downloading changes…');
  }

  return <>
    <header className="page-heading">
      <div><h1 id="repo-title">Projects</h1><p>See what’s changed in your Git projects.</p></div>
      <div className="controls">
        <Action id="refresh" icon={RefreshCw} disabled={busy} className="quiet"
          onClick={() => void run(async () => { accept(await api.scan()); }, 'Looking for projects…')}>Rescan folders</Action>
        <AddProject busy={busy} folders={folders} defaultFolder={snapshot?.defaultFolder}
          clone={(url, folder) => run(async () => { accept(await api.clone(url, folder)); return 'Project added.'; }, '', false)} />
      </div>
    </header>
    <div className="pulse" id="repo-pulse">
      <div><span className="pulse-dot gold" aria-hidden="true" /><strong>{snapshot ? repos.filter(repo => repo.behind).length : '—'}</strong><span>with new changes</span></div>
      <div><span className="pulse-dot blue" aria-hidden="true" /><strong>{snapshot ? repos.filter(repo => repo.subscribed).length : '—'}</strong><span>watched</span></div>
      <div><span className="pulse-dot white" aria-hidden="true" /><strong>{snapshot ? repos.length : '—'}</strong><span>projects on this Mac</span></div>
    </div>
    <div className="controls toolbar">
      <label className="search-control"><Search size={16} aria-hidden="true" />
        <Input ref={search} id="search" type="search" value={query} onValueChange={setQuery}
          placeholder="Find a project" aria-label="Find a project" />
      </label>
      <Action id="fetch" icon={RefreshCw} disabled={busy || !repos.length} onClick={() => operate('fetch')}>
        {count ? 'Check selected projects (' + count + ')' : 'Check all projects'}
      </Action>
      <Action id="pull" icon={ArrowDownToLine} className="primary" disabled={busy || !repos.length} onClick={() => operate('pull')}>
        {count ? 'Download selected changes (' + count + ')' : 'Download all changes'}
      </Action>
    </div>
    <output id="message" aria-live="polite">{message}</output>
    <div className="project-list">
      <div className="project-table-head">
        <div className="project-select-all"><TickBox id="select-all" aria-labelledby="select-all-label"
          disabled={!visible.length} checked={allVisibleSelected}
          indeterminate={!allVisibleSelected && visible.some(repo => selected.has(repo.directory))}
          onCheckedChange={selectVisible} /><span id="select-all-label" onClick={() => selectVisible(!allVisibleSelected)}>Select all shown</span></div>
        <span className="project-check">Last checked</span><span className="watch-heading">Notify me</span>
      </div>
      <div id="repos">
        {[
          ['Needs attention', visible.filter(needsAttention)],
          ['Up to date', visible.filter(repo => !needsAttention(repo))]
        ].filter(([, group]) => group.length).map(([title, group]) => <section key={title} className="project-group">
          <h2>{title}</h2>
          {group.map(repo => <ProjectRow key={repo.directory} repo={repo} busy={busy} showFolder={folders.length > 1} selected={selected.has(repo.directory)}
            onSelect={checked => selectOne(repo.directory, checked)}
            onWatch={checked => void run(async () => {
              await api.subscribe(repo.directory, checked);
            }, 'Saving notification preference…')} />)}
        </section>)}
        {!visible.length && <div className="empty"><p>{!snapshot ? 'Looking for projects…' : query ?
          'No projects match your search.' : folders.length ?
            'Add a project from GitLab or add a folder that already contains projects.' : 'Add a project folder to get started.'}</p>
          {snapshot && !query && <Button className="project-folder-link" onClick={openFolders}>Manage project folders</Button>}
        </div>}
      </div>
      {Boolean(snapshot?.failures?.length) && <details className="empty project-scan-failures">
        <summary>Couldn’t read {snapshot.failures.length} {snapshot.failures.length === 1 ? 'location' : 'locations'}</summary>
        <ul>{snapshot.failures.map(location => <li key={location}>{location}</li>)}</ul>
      </details>}
    </div>
  </>;
}
