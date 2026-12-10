import { useEffect, useRef, useState } from 'react';
import { Button } from '@base-ui/react/button';
import { Checkbox } from '@base-ui/react/checkbox';
import { Dialog } from '@base-ui/react/dialog';
import { Input } from '@base-ui/react/input';
import { ArrowDownToLine, Check, Minus, Plus, RefreshCw, Search, X } from 'lucide-react';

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

function Action({ icon: Icon, children, className = '', ...props }) {
  return <Button className={'with-icon ' + className} type="button" {...props}>
    <Icon size={16} aria-hidden="true" />
    {children}
  </Button>;
}

function TickBox({ className = '', indeterminate = false, ...props }) {
  return <Checkbox.Root className={'base-checkbox ' + className} indeterminate={indeterminate} {...props}>
    <Checkbox.Indicator className="base-checkbox-indicator">
      {indeterminate ? <Minus size={12} aria-hidden="true" /> : <Check size={12} aria-hidden="true" />}
    </Checkbox.Indicator>
  </Checkbox.Root>;
}

function AddProject({ busy, clone }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [message, setMessage] = useState('');
  const inputRef = useRef(null);

  function changeOpen(next, details) {
    if (busy) {
      details.cancel();
      return;
    }
    setOpen(next);
    if (next) setMessage('');
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setMessage('Adding the project…');
    try {
      await clone(url);
      setMessage('');
      setUrl('');
      setOpen(false);
    } catch (error) {
      setMessage(cleanError(error));
    }
  }

  return <Dialog.Root open={open} onOpenChange={changeOpen}>
    <Dialog.Trigger id="clone-open" disabled={busy} className="primary with-icon">
      <Plus size={16} aria-hidden="true" /> Add a project
    </Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Backdrop className="project-dialog-backdrop" />
      <Dialog.Popup className="project-dialog" data-projects-modal initialFocus={inputRef}>
        <form onSubmit={submit}>
          <div className="dialog-heading">
            <Dialog.Title id="clone-title">Add a GitLab project</Dialog.Title>
            <Dialog.Close id="clone-dismiss" className="icon-button" disabled={busy} aria-label="Close dialog" title="Close">
              <X size={16} aria-hidden="true" />
            </Dialog.Close>
          </div>
          <Dialog.Description>Copy the clone link from GitLab. Dev Studio puts the project in its group’s folder under ~/Projects.</Dialog.Description>
          <label className="project-field" htmlFor="clone-url">GitLab clone link</label>
          <Input ref={inputRef} id="clone-url" type="text" value={url} onValueChange={setUrl}
            placeholder="git@gitlab.com:group/project.git" required maxLength={2048} readOnly={busy} />
          <output id="clone-error" aria-live="polite">{message}</output>
          <div className="controls dialog-actions">
            <Dialog.Close id="clone-close" disabled={busy}>Cancel</Dialog.Close>
            <Button type="submit" className="primary" disabled={busy}>Add project</Button>
          </div>
        </form>
      </Dialog.Popup>
    </Dialog.Portal>
  </Dialog.Root>;
}

function ProjectRow({ repo, selected, busy, onSelect, onWatch }) {
  const parts = repo.name.split('/');
  const title = parts.pop();
  const checkedAt = repo.lastCheck ? new Date(repo.lastCheck) : null;
  const branch = repo.branch === '(detached)' ? 'No branch selected' : repo.branch;
  return <div className={'project-row' + (selected ? ' selected' : '')}>
    <TickBox aria-label={'Select ' + repo.name} checked={selected} onCheckedChange={onSelect} />
    <div><strong>{title}</strong><small>{[parts.join('/'), branch].filter(Boolean).join(' / ')}</small></div>
    <div className={'project-status' + (needsAttention(repo) ? ' attention' : '')}>
      <span>{status(repo)}</span>
      {repo.checkFailed && Boolean(repo.behind) && <small>Latest online check failed</small>}
    </div>
    <small className="project-check" title={checkedAt ? 'Last check: ' + checkedAt.toLocaleString() : 'No successful online check yet'}>
      {checkedAt ? checkedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : 'Never'}
    </small>
    <TickBox className="project-watch" aria-label={'Notify me about ' + repo.name} disabled={busy || !repo.remote}
      checked={repo.subscribed} onCheckedChange={onWatch}
      title={repo.remote ? 'Check for new online changes while Dev Studio runs' : 'Link an online branch to use notifications'} />
  </div>;
}

function cleanError(error) {
  return error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

export function ProjectsScreen({ api, onSnapshot, sample = null }) {
  const [snapshot, setSnapshot] = useState(sample);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [busy, setBusy] = useState(!sample);
  const [message, setMessage] = useState(sample ? '' : 'Looking for projects…');
  const pending = useRef(!sample);
  const search = useRef(null);
  const repos = snapshot?.repos ?? [];
  const visible = repos.filter(repo => (repo.name + ' ' + repo.branch).toLowerCase().includes(query.toLowerCase().trim()));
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
    function filter(event) {
      setQuery(event.detail);
      search.current?.focus();
    }
    document.addEventListener('projects:filter', filter);
    return () => {
      active = false;
      if (typeof unsubscribe === 'function') unsubscribe();
      document.removeEventListener('projects:filter', filter);
    };
  }, [api, onSnapshot, sample]);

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
        const name = repos.find(repo => repo.directory === result.directory)?.name ?? result.directory;
        return name + ': ' + (resultLabels[result.message] ?? 'Could not complete the request. Check the connection and GitLab access.');
      }).join('\n');
    }, operation === 'fetch' ? 'Checking GitLab…' : 'Downloading changes…');
  }

  return <>
    <header className="page-heading">
      <div><h1 id="repo-title">Projects</h1><p>Get the latest changes for your GitLab projects.</p></div>
      <div className="controls">
        <Action id="refresh" icon={RefreshCw} disabled={busy} className="quiet"
          onClick={() => void run(async () => { accept(await api.scan()); }, 'Looking for projects…')}>Rescan folder</Action>
        <AddProject busy={busy} clone={url => run(async () => { accept(await api.clone(url)); return 'Project added.'; }, '', false)} />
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
          {group.map(repo => <ProjectRow key={repo.directory} repo={repo} busy={busy} selected={selected.has(repo.directory)}
            onSelect={checked => selectOne(repo.directory, checked)}
            onWatch={checked => void run(async () => {
              await api.subscribe(repo.directory, checked);
            }, 'Saving notification preference…')} />)}
        </section>)}
        {!visible.length && <p className="empty">{!snapshot ? 'Looking for projects…' : query ?
          'No projects match your search.' : 'Add a project from GitLab, or move an existing project into ~/Projects.'}</p>}
      </div>
      {Boolean(snapshot?.failures?.length) && <p className="empty">Could not read {snapshot.failures.length} project locations.</p>}
    </div>
  </>;
}
