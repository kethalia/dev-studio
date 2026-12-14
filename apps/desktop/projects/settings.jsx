import { useState } from 'react';
import { Input } from '@base-ui/react/input';
import { Button } from '@base-ui/react/button';
import { FolderPlus } from 'lucide-react';
import { Action, cleanError } from '../ui.jsx';

function CatalogFilter({ id, title, help, placeholder, action, saved, disabled, save, change, clearNotice }) {
  const [draft, setDraft] = useState(null);
  const current = saved?.join(', ') ?? '';
  function submit(event) {
    event.preventDefault();
    if (draft === null) return;
    void change(async () => {
      await save(draft.split(',').map(value => value.trim()).filter(Boolean));
      setDraft(null);
    }, title + ' saved.');
  }

  return <form className="appearance-section project-refresh-settings catalog-filter" onSubmit={submit}>
    <div>
      <h3><label htmlFor={id}>{title}</label></h3>
      <p id={id + '-help'}>{help}</p>
    </div>
    <div className="controls wrapped">
      <Input id={id} placeholder={placeholder} aria-describedby={id + '-help'} disabled={disabled}
        value={draft ?? current} onValueChange={value => { setDraft(value); clearNotice(); }} />
      <Button type="submit" disabled={disabled || draft === null || draft === current}>{action}</Button>
    </div>
  </form>;
}

export function ProjectFolderSettings({ api, snapshot }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [interval, setIntervalDraft] = useState(null);
  const folders = snapshot?.folders ?? [];
  const savedInterval = snapshot?.localRefreshMinutes;
  const displayedInterval = interval ?? savedInterval ?? '';

  function saveInterval(event) {
    event.preventDefault();
    void change(async () => {
      await api.setLocalRefreshMinutes(Number(displayedInterval));
      setIntervalDraft(null);
    }, 'Local check interval saved.');
  }

  async function change(action, success = '') {
    setBusy(true);
    setNotice('');
    try {
      await action();
      setNotice(success);
    } catch (error) {
      setNotice(cleanError(error));
    } finally {
      setBusy(false);
    }
  }

  return <section className="appearance-panel project-folder-settings" aria-labelledby="project-folders-title">
    <div className="folder-heading">
      <h2 id="project-folders-title">Project folders</h2>
      <Action icon={FolderPlus} disabled={busy || !snapshot} onClick={() => void change(() => api.add())}>Add folder</Action>
    </div>
    <p>Choose a default folder for clones. Stopping a scan leaves your files on disk.</p>
    {folders.length > 0 && <ul className="project-folder-list">
      {folders.map(folder => <li key={folder}>
        <div className="project-folder-path">
          <strong>{folder}</strong>
          {snapshot.defaultFolder === folder && <small>Default for new clones</small>}
          {snapshot.failures.includes(folder) && <small>Couldn’t read this folder</small>}
        </div>
        <div className="controls wrapped">
          {snapshot.defaultFolder !== folder && <Button disabled={busy} onClick={() => void change(() => api.setDefault(folder))}
            aria-label={'Set default clone folder to ' + folder}>Set as default</Button>}
          <Button disabled={busy} onClick={() => void change(() => api.remove(folder), 'Stopped scanning ' + folder + '. Files remain on disk.')}
            aria-label={'Stop scanning ' + folder}>Stop scanning</Button>
        </div>
      </li>)}
    </ul>}
    {snapshot && !folders.length && <p>Add a folder to start finding projects.</p>}
    <form className="appearance-section project-refresh-settings" onSubmit={saveInterval}>
      <div>
        <h3 id="local-refresh-title">Local status checks</h3>
        <p id="local-refresh-help">Check every 1–60 minutes while visible. Watched projects also check online every 3 minutes while Dev Studio runs.</p>
      </div>
      <div className="controls wrapped">
        <label htmlFor="local-refresh-minutes">Check every</label>
        <Input id="local-refresh-minutes" type="number" min={1} max={60} step={1} required
          disabled={busy || !snapshot} value={displayedInterval} onValueChange={value => { setIntervalDraft(value); setNotice(''); }}
          aria-describedby="local-refresh-help local-refresh-unit" />
        <span id="local-refresh-unit">{Number(displayedInterval) === 1 ? 'minute' : 'minutes'}</span>
        <Button type="submit" disabled={busy || savedInterval === undefined || Number(displayedInterval) === savedInterval}>Save</Button>
      </div>
    </form>
    <CatalogFilter id="github-organizations" title="GitHub organizations" action="Save organizations"
      help="Only show repositories owned by these organizations. Separate names with commas. Leave blank to include all your repositories."
      placeholder="Organization names" saved={snapshot?.githubOrganizations} save={api.setGitHubOrganizations}
      disabled={busy || !snapshot} change={change} clearNotice={() => setNotice('')} />
    <CatalogFilter id="gitlab-groups" title="GitLab groups" action="Save groups"
      help="Only show projects in these groups and their subgroups. Separate host/group paths with commas. Hosts without a filter show all membership projects."
      placeholder="host/group, host/group/subgroup" saved={snapshot?.gitlabGroups} save={api.setGitLabGroups}
      disabled={busy || !snapshot} change={change} clearNotice={() => setNotice('')} />
    <output className="appearance-message" aria-live="polite">{notice}</output>
  </section>;
}
